// server/src/orchestrator/tier1-chat.ts
// Authoritative chat task lifecycle — Phase 1.
//
// Chat requests now route through AgentManager.executeAndWait(), creating
// a real AgentTask that enters the authoritative agent lifecycle:
//   Chat → AgentManager → Agent → Strategy → Model → Result → Chat
//
// Phase 5: the deprecated streamTier1Chat OpenRouter bypass was removed —
// the /chat route uses runChatViaAgentManager exclusively.
//
// Session history (conversation context) is preserved via the existing
// in-memory sessionHistories Map. History is passed to the agent via
// task.context.recentMessages and embedded in the task description so
// the single-shot strategy can include it in the model call.

import { makeEvent, broadcast } from '../ws/events.js';
import type { OrchestratorMessage } from './engine.js';
import { agentManager } from '../orchestration/agent-manager.js';
import type { AgentTask, TaskPriority, TaskType } from '../types.js';
import type { TenantScope } from '../tenancy/scope.js';
import { sanitizeWorkspacePaths, workspaceRelativePath, type WorkspaceIdentity } from '../workspace/service.js';
import { executeWorkspaceFileRead } from '../orchestration/capabilities/workspace-file-read.js';
import { modelRouter } from '../orchestration/model-router.js';
import { selectNormalChatCapability, type NormalChatCapability } from './normal-chat-capabilities.js';
import { executionModeForChatMode } from '../orchestration/tool-policy.js';
// Step 3a — skills in chat: explicit /<skill-name> resolution (allowlist),
// implicit catalogue for agent modes, agent:step emission.
import {
  resolveSkillReference,
  isUnknownSkillReference,
  nearestInstalledSkill,
  buildSkillPromptInjection,
  getSkillInstructions,
  executeSkillForChat,
  buildSkillCatalogue,
} from './skill-injection.js';
import { addStep } from '../observability/traces.js';

// Session-scoped history for Tier 1 chat. We keep this in-memory because
// the directive says Tier 1 is "99% of the time" — storing every casual
// message in Postgres would be wasteful. The existing messages table
// still holds the messages if needed for plan generation; this is just
// a conversation-context cache for the LLM call.
interface SessionHistory {
  messages: OrchestratorMessage[];
}
const sessionHistories = new Map<string, SessionHistory>();

function scopedSessionKey(sessionId: string, scope?: TenantScope): string {
  return scope ? `${scope.userId}:${scope.projectId}:${sessionId}` : sessionId;
}

export function getSessionHistory(sessionId: string, scope?: TenantScope): OrchestratorMessage[] {
  if (scope) return sessionHistories.get(scopedSessionKey(sessionId, scope))?.messages ?? [];
  // HTTP callers always pass scope. This fallback exists only for historical
  // in-process test helpers that inspect one isolated legacy session.
  const suffix = `:${sessionId}`;
  const matches = [...sessionHistories.entries()].filter(([key]) => key.endsWith(suffix));
  return matches.length === 1 ? matches[0][1].messages : [];
}

export function appendSessionMessage(sessionId: string, msg: OrchestratorMessage, scope?: TenantScope): void {
  const key = scopedSessionKey(sessionId, scope);
  let hist = sessionHistories.get(key);
  if (!hist) {
    hist = { messages: [] };
    sessionHistories.set(key, hist);
  }
  hist.messages.push(msg);
  // Cap history at 50 turns to avoid unbounded growth
  if (hist.messages.length > 50) {
    hist.messages = hist.messages.slice(-50);
  }
}

export function clearSessionHistory(sessionId: string, scope?: TenantScope): void {
  if (scope) {
    sessionHistories.delete(scopedSessionKey(sessionId, scope));
    return;
  }
  const suffix = `:${sessionId}`;
  for (const key of sessionHistories.keys()) {
    if (key === sessionId || key.endsWith(suffix)) sessionHistories.delete(key);
  }
}

// ── Stream a Tier 1 chat completion ──────────────────────────────────────


// ── Authoritative chat task lifecycle (Phase 1) ──────────────────────────
//
// The /chat route handler — creates a real AgentTask dispatched through
// AgentManager.executeAndWait() (the authoritative agent task lifecycle).
// It creates a real AgentTask and dispatches it through AgentManager's
// executeAndWait() — the authoritative agent task lifecycle.
//
// The agent (architect-agent by default) executes via the existing
// strategy dispatcher → model router → engine (stub/ollama/openrouter/etc).
// The response streams back to the frontend via the existing agent:chunk,
// agent:start, and agent:complete WS events — which ChatPanel already
// subscribes to (ChatPanel.tsx:75, 98, 119).
//
// Session history (conversation context) is preserved via the existing
// appendSessionMessage / getSessionHistory functions. History is passed
// to the agent via task.context.recentMessages and embedded in the task
// description so the single-shot strategy includes it in the model call.

const CHAT_AGENT_ID = 'architect-agent';

// Editor context received from the frontend. It contains only relative editor
// paths and unsaved buffer content; the workspace root is resolved server-side.
interface WorkspaceContext {
  /** Fallback root path when WorkspaceIdentity.rootPath is unavailable
   *  (e.g. in-process unit callers). Read at the rootPath resolution below. */
  workspaceRoot?: string;
  activeFile?: string;
  openFiles?: string[];
  activeFileContent?: string;  // Phase 2: live editor buffer (includes unsaved edits)
  selection?: {                 // Phase 4: live Monaco selection
    text: string;
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
  };
}

export async function runChatViaAgentManager(
  sessionId: string,
  userMessage: string,
  taskId: string,
  scopeOrLegacyUser?: TenantScope | string,
  workspaceContext?: WorkspaceContext,
  workspace?: WorkspaceIdentity,
  capability?: NormalChatCapability,
  mode: 'ask' | 'debug' | 'build' | 'investigate' = 'ask',
  webSearch: boolean = false,
): Promise<void> {
  // Only legacy in-process tests use the string form. HTTP routes always pass a
  // server-resolved scope. The derived project ID is neither persisted nor an
  // owned project, so a WebSocket client cannot subscribe to it.
  const scope: TenantScope = typeof scopeOrLegacyUser === 'string'
    ? {
      userId: scopeOrLegacyUser,
      projectId: `legacy-internal-${scopeOrLegacyUser}`,
    }
    : scopeOrLegacyUser ?? {
      userId: 'legacy-internal',
      projectId: 'legacy-internal-anonymous',
    };
  // 1. Append user message to session history (preserving conversation context)
  appendSessionMessage(sessionId, { role: 'user', content: userMessage }, scope);
  const history = getSessionHistory(sessionId, scope);
  const recentHistory = history.slice(-10); // last 10 turns

  // 2. Resolve editor paths below the server-owned workspace. The root itself
  // is never a client input. Legacy direct unit calls retain an isolated temp
  // root, but production HTTP always provides WorkspaceService output.
  const rootPath = workspace?.rootPath ?? workspaceContext?.workspaceRoot ?? '/tmp/code-siren-chat';
  const activeFiles = workspace
    ? sanitizeWorkspacePaths(workspace, [workspaceContext?.activeFile ?? '', ...(workspaceContext?.openFiles ?? [])])
    : [workspaceContext?.activeFile, ...(workspaceContext?.openFiles ?? [])].filter((path): path is string => Boolean(path));
  let activeFilePath: string | undefined;
  if (workspace && workspaceContext?.activeFile) {
    try {
      activeFilePath = workspaceRelativePath(workspace, workspaceContext.activeFile);
    } catch {
      activeFilePath = undefined;
    }
  }
  if (!workspace) activeFilePath = workspaceContext?.activeFile;

  const selectedCapability = capability ?? selectNormalChatCapability(userMessage, activeFilePath);
  const capabilityEvidence = selectedCapability.kind === 'read-explain' && workspace
    ? await executeWorkspaceFileRead(workspace, selectedCapability.path)
    : undefined;

  // 3. Build task description — include conversation history for context.
  //    Phase 3: Live editor content is NO LONGER injected into the task
  //    description. Instead, it goes through task.context.liveEditorContent
  //    → ContextManager.assemble() → ContextBundle.openFiles →
  //    formatContextBundle() → system prompt. This gives ONE authoritative
  //    representation of the file, in the system prompt, preventing the
  //    model from receiving conflicting live and disk versions.

  // ── Mode-specific instructions ──────────────────────────────────────
  // The mode shapes the AI's behavior without changing the underlying
  // engine. Each mode prepends a mode-specific directive to the task
  // description so the agent adapts its response style.
  const MODE_DIRECTIVES: Record<string, string> = {
    ask: '[MODE: ask] This is a casual question. Answer concisely. No code execution, no tool calling, no file changes. Just explain.',
    debug: '[MODE: debug] The user wants to debug something. Analyze the code, identify potential issues, suggest fixes. If you see errors, explain the root cause. You may suggest commands to run but do not execute them.',
    build: '[MODE: build] The user wants to build something. You may write code, create files, run commands, and use tools. Be thorough — plan, implement, test, verify.',
    investigate: '[MODE: investigate] The user wants research or analysis. Use web search if available. Gather information from multiple sources, cite URLs, and synthesize findings. Be comprehensive.',
  };
  const modeDirective = MODE_DIRECTIVES[mode] ?? MODE_DIRECTIVES.ask;

  // ── Step 3a: skills in chat ─────────────────────────────────────────
  // EXPLICIT: a message starting with /<skill-name> resolves against the
  // INSTALLED skills (allowlist — no path or name tricks). The skill's
  // instructions are injected into the prompt for THIS message only, wrapped
  // in clear delimiters as untrusted reference text. This is pure prompt
  // content: it works in ask mode too and runs ZERO tools. TOML
  // tool-sequence skills run through the shared executor and their output
  // goes in as context.
  let skillContext = '';
  const skillRef = resolveSkillReference(userMessage);
  if (skillRef) {
    const { getSkill } = await import('../skills/executor.js');
    const manifest = getSkill(skillRef.name);
    if (manifest) {
      // Real agent:step event so the Thought Process panel shows the skill use.
      addStep(taskId, {
        kind: 'tool-call',
        label: `Using skill ${skillRef.name}`,
        input: { skill: skillRef.name },
        meta: { skill: skillRef.name, source: 'explicit-slash-reference', chatMode: mode },
        status: 'succeeded',
      });
      broadcast(makeEvent('agent:thinking' as any, {
        taskId, sessionId,
        phase: 'skill',
        message: `Using skill ${skillRef.name}`,
        ts: Date.now(),
      }, scope));

      const instructions = getSkillInstructions(manifest);
      if (instructions) {
        // Prompt-based skill: inject the instructions as untrusted reference.
        skillContext = `\n\n${buildSkillPromptInjection(skillRef.name, instructions)}\n\n`;
      } else {
        // Tool-sequence skill: run it through the executor (same gates as any
        // tool path) and inject the outputs as context.
        const output = await executeSkillForChat(skillRef.name, skillRef.remainingMessage);
        skillContext = `\n\n${output}\n\n`;
      }
      // The model sees the skill reference (for context) + the remaining
      // message as the actual request.
      if (skillRef.remainingMessage) {
        skillContext += `[The user invoked the skill /${skillRef.name} with this request: ${skillRef.remainingMessage}]\n\n`;
      }
    }
  } else {
    const unknownSkill = isUnknownSkillReference(userMessage);
    if (unknownSkill) {
      // A /-token that looks like a skill reference but is NOT installed.
      // Clear error to the user — no silent fallthrough to plain chat.
      const { listInstalledSkills } = await import('../skills/executor.js');
      const names = listInstalledSkills().map((s) => s.name).sort();
      // Step 3b-3: did-you-mean for typos of an installed skill (edit
      // distance ≤ 2). Path-like messages never reach here (the grammar
      // in skill-injection.ts already classified them as normal chat).
      const suggestion = nearestInstalledSkill(unknownSkill);
      const errText =
        `Unknown skill "/${unknownSkill}". It is not installed, so nothing was run. ` +
        (suggestion ? `Did you mean "/${suggestion}"? ` : '') +
        `Installed skills: ${names.length > 0 ? names.join(', ') : '(none)'}.`;
      appendSessionMessage(sessionId, { role: 'assistant', content: errText }, scope);
      broadcast(makeEvent('agent:error' as any, {
        agentId: CHAT_AGENT_ID,
        taskId,
        sessionId,
        error: errText,
        recoverable: true,
      }, scope));
      console.log(`[orchestrator:chat] unknown skill reference /${unknownSkill} — reported to user`);
      return;
    }
  }

  // IMPLICIT: in debug / build / investigate modes, a compact catalogue of
  // installed skills goes into the agent prompt. The model loads one by
  // calling ai-prompt with the skill's name (allowlist-checked in the tool).
  // Ask mode stays lean — no catalogue, zero tools.
  // Step 3b-4: the catalogue now lists ALL installed skills (~40-char
  // one-liners, name-only fallback ladder) instead of cutting at ~10.
  let skillCatalogue = '';
  if (mode === 'debug' || mode === 'build' || mode === 'investigate') {
    skillCatalogue = buildSkillCatalogue(800);
    if (skillCatalogue) {
      skillCatalogue = `\n\n[Available skills]\n${skillCatalogue}\n`;
    }
  }

  // ── Web search (webSearch toggle / investigate mode) ────────────────
  // Calls the shared `web_search` tool (Tavily SearchProvider), then injects
  // the cited results (title, URL, snippet) as context. No key configured → a
  // clear "Settings → API Hub → Tool API → Tavily" notice and NO fabricated
  // results. Wikipedia is NOT a silent fallback here (it would only be used via
  // a labelled "Wikipedia lookup" skill, never as a hidden substitute).
  let webSearchContext = '';
  if (webSearch) {
    try {
      broadcast(makeEvent('agent:thinking' as any, {
        taskId, sessionId,
        phase: 'web-search',
        message: 'Searching the web for relevant information',
        ts: Date.now(),
      }, scope));

      const searchQuery = userMessage.trim().slice(0, 200);
      const { toolRegistry } = await import('../agents/_shared/tool-registry.js');
      const result = await toolRegistry.execute('web_search', {
        query: searchQuery,
        max_results: 5,
      });

      if (!result.success) {
        const notConfigured = (result.meta as { notConfigured?: boolean })?.notConfigured;
        webSearchContext = notConfigured
          ? '\n\n[Web search unavailable — add a Tavily key under Settings → API Hub → Tool API → Tavily to enable web search. No results were fetched.]\n'
          : `\n\n[Web search failed — proceeding without search results: ${result.content}]\n`;
      } else {
        const results = (result.meta?.results ?? []) as Array<{ title: string; url: string; snippet: string }>;
        if (results.length > 0) {
          webSearchContext = '\n\n[Web Search Results]\n';
          for (const r of results) {
            webSearchContext += `- ${r.title}: ${r.snippet}\n  URL: ${r.url}\n`;
          }
        } else {
          webSearchContext = `\n\n[Web search returned no results for: ${searchQuery}]\n`;
        }
      }
    } catch (err) {
      console.warn(`[orchestrator:chat] web search failed: ${(err as Error).message}`);
      webSearchContext = '\n\n[Web search failed — proceeding without search results]\n';
    }
  }

  const conversationContext = (modeDirective + skillCatalogue + skillContext + webSearchContext + '\n\n' +
    (skillRef
      ? `[The user's message, for context: ${userMessage.slice(0, 500)}]\n\n` +
        (skillRef.remainingMessage ? `Current request:\n${skillRef.remainingMessage}` : `Current request: follow the /${skillRef.name} skill's guidance.`)
      : recentHistory.length > 1
        ? recentHistory.slice(0, -1)
            .map(m => `${m.role.toUpperCase()}: ${m.content}`)
            .join('\n\n')
          + '\n\nCurrent request:\n' + userMessage
        : userMessage)
  );

  // 4. Create an authoritative AgentTask with real workspace identity.
  //    Phase 3: live editor content goes through task.context (not task.description)
  //    so ContextManager can use it as the authoritative source for the active file.
  const task: AgentTask = {
    id: taskId,
    projectId: scope.projectId,
    sessionId,
    agentId: CHAT_AGENT_ID,
    type: 'chat' as TaskType,
    description: conversationContext,
    context: {
      projectId: scope.projectId,
      rootPath,               // real workspace root (or honest placeholder)
      techStack: {},
      activeFiles,            // real open files from the editor
      recentMessages: recentHistory.map(m => m.content),
      userId: scope.userId,
      // Phase 3: live editor content — ContextManager uses this instead of
      // reading from disk for the active file. Precedence: live > disk > none.
      activeFilePath,
      liveEditorContent: activeFilePath ? workspaceContext?.activeFileContent : undefined,
      // Phase 4: live editor selection — ContextManager includes this in
      // the ContextBundle as the active selection.
      selection: activeFilePath ? workspaceContext?.selection : undefined,
      capability: selectedCapability.kind === 'read-explain'
        ? { kind: 'read-explain', path: selectedCapability.path }
        : undefined,
      capabilityEvidence: capabilityEvidence && selectedCapability.kind === 'read-explain'
        ? {
          name: 'workspace_file_read',
          path: selectedCapability.path,
          content: capabilityEvidence.content,
          success: capabilityEvidence.success,
        }
        : undefined,
      capabilityUnavailable: selectedCapability.kind === 'read-explain' && modelRouter.getPreferredEngine() === 'stub'
        ? 'The workspace file was read, but no real language-model provider is configured to produce an explanation. No synthetic explanation was generated.'
        : undefined,
    },
    files: [],
    priority: 'normal' as TaskPriority,
    // Step 2c — chat mode drives both the strategy and the tool policy.
    // ask -> single-shot (zero tool calls); debug/build/investigate -> react,
    // with the tool gate in react.ts/codeact.ts enforcing read-only / all /
    // web-only tools respectively. Explicit tool use (/skill, web toggle)
    // bypasses the loop and is unaffected.
    executionMode: executionModeForChatMode(mode),
    chatMode: mode,
    origin: 'chat',
    createdAt: Date.now(),
  };

  console.log(`[orchestrator:chat] dispatching task ${taskId} via AgentManager (session ${sessionId}, project=${scope.projectId}, agent=${CHAT_AGENT_ID}, activeFiles=${activeFiles.length}, hasLiveContent=${!!activeFilePath && workspaceContext?.activeFileContent})`);

  // 4. Execute through the authoritative AgentManager lifecycle.
  //    executeAndWait() broadcasts:
  //      - agent:start (ChatPanel.tsx:75 — sets isGenerating=true)
  //      - agent:chunk (ChatPanel.tsx:98 — appends text to streaming bubble)
  //      - agent:complete (ChatPanel.tsx:119 — marks done)
  //      - agent:error (ChatPanel.tsx:128 — shows error notification)
  //    It also creates a trace (startTrace/completeTrace).
  //    It also broadcasts relay:milestone-start for non-voice tasks —
  //    we broadcast relay:milestone-complete afterward to reset relay state.
  const result = await agentManager.executeAndWait(task);

  // 5. Reset relay state — executeAndWait broadcasts relay:milestone-start
  //    for non-voice tasks. Broadcast relay:milestone-complete so
  //    RelayContext doesn't stay stuck in 'running' state.
  broadcast(makeEvent('relay:milestone-complete' as any, {
    planId: 'chat',
    milestoneId: task.id,
    summary: result.error
      ? `Chat task failed: ${result.error}`
      : 'Chat task completed',
  }, scope));

  // 6. Append assistant response to session history
  if (result.text) {
    appendSessionMessage(sessionId, { role: 'assistant', content: result.text }, scope);
  }

  // 7. Log result
  if (result.error) {
    console.error(`[orchestrator:chat] task ${taskId} failed: ${result.error}`);
  } else {
    console.log(`[orchestrator:chat] task ${taskId} completed via AgentManager (${result.text.length} chars)`);
  }
}
