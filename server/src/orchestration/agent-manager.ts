// server/src/orchestration/agent-manager.ts
// AgentManager — PDF Section 14.
//
// `send(task)` is the SINGLE entry point for any agent invocation.
// A spoken command, a typed command, and (later) a gesture all resolve to the
// SAME AgentTask shape and travel through the SAME send() call (directive Section 7).
//
// Step 2: now wraps every run in a trace (startTrace / addStep / completeTrace)
// so each strategy invocation is inspectable. The trace format is the seed of
// server/observability/ (Section 6 #10) — captured now while it's cheap.

import { v4 as uuid } from 'uuid';
import { memoryEngine } from '../memory/engine.js';
import { detectGaps, buildClarifyingQuestion } from '../orchestrator/clarify.js';
import type { IAgent } from '../agents/base-agent.js';
import type {
  AgentTask,
  AgentChunk,
  AgentEvent,
} from '../types.js';
import { makeEvent, broadcast } from '../ws/events.js';
import { ghostMode } from './ghost-mode.js';
import {
  startTrace,
  completeTrace,
  setOutcome,
  addStep,
  addToolResult,
} from '../observability/traces.js';
import { contextManager } from '../context/manager.js';
import { ensureOwnedSession, type SessionScope, type TenantScope } from '../tenancy/scope.js';
import { iterateWithTenantScope } from '../tenancy/execution-scope.js';
import { resolveWorkspace } from '../workspace/service.js';
import { checkpointRecorder, iterateWithCheckpointTaskId } from './checkpoint-hooks.js';
import { diagnoseHalt } from './task-recovery.js';

class AgentManager {
  private agents = new Map<string, IAgent>();
  private activeTasks = new Map<string, { task: AgentTask; abort: AbortController }>();

  // ── Phase B (Context Manager) — assemble contextBundle for a task ────────
  //
  // Per directive Section 4: this is called inside send() / executeAndWait()
  // BEFORE the task reaches the target agent. The result is attached to the
  // task as `task.contextBundle` (an additive optional field — see types.ts).
  //
  // TIMEOUT + FAIL-OPEN BEHAVIOR (deliberate exception to fail-closed):
  //
  //   The whole rest of Code Siren fails closed — if anything goes wrong,
  //   the operation is aborted. This is the ONE deliberate exception:
  //   context assembly failing should NOT block the agent pipeline. The
  //   agent can still do its job without an assembled bundle (it'll just
  //   have less context). Blocking here would turn a context-assembly bug
  //   into a complete outage of the agent system, which is much worse
  //   than a degraded (bundle-less) dispatch.
  //
  //   DO NOT "fix" this to fail-closed without explicit discussion — the
  //   trade-off is intentional and documented per directive Section 4.
  //
  // Implementation:
  //   - 2-second outer timeout via Promise.race
  //   - On timeout OR any thrown error: log the failure and return undefined
  //   - The caller (send/executeAndWait) attaches the result to
  //     task.contextBundle; undefined means "no bundle, dispatch anyway"
  private async assembleContextBundle(task: AgentTask): Promise<import('../context/types.js').ContextBundle | undefined> {
    const ASSEMBLE_TIMEOUT_MS = 2000;
    const userId = task.context.userId ?? 'unknown';
    const agentId = task.agentId;
    // modelId is '' in Phase B — the budget module falls back to 32K + warning.
    // A future phase can populate this when model selection gets richer.
    const modelId = '';

    try {
      const result = await Promise.race([
        contextManager.assemble({ userId, agentId, task, modelId }),
        new Promise<undefined>((resolve) =>
          setTimeout(() => {
            console.warn(`[manager] context assembly timed out after ${ASSEMBLE_TIMEOUT_MS}ms (task=${task.id}) — dispatching without bundle (fail-open)`);
            resolve(undefined);
          }, ASSEMBLE_TIMEOUT_MS),
        ),
      ]);
      // Phase 3 (item 9): recall the user's durable preferences + attach to
      // the bundle so agents can consult them before acting. Fail-open — a
      // recall error or empty prefs doesn't block dispatch.
      if (result && task.projectId && userId !== 'unknown') {
        try {
          const prefs = await memoryEngine.recallPreferences({ userId, projectId: task.projectId });
          if (prefs.length > 0) result.preferences = prefs;
        } catch (err: any) {
          console.warn(`[manager] preference recall failed: ${err.message} (task=${task.id}) — dispatching without preferences`);
        }
      }
      return result;
    } catch (err: any) {
      console.warn(`[manager] context assembly failed: ${err.message} (task=${task.id}) — dispatching without bundle (fail-open)`);
      return undefined;
    }
  }

  register(agent: IAgent): void {
    if (this.agents.has(agent.id)) {
      throw new Error(`Agent already registered: ${agent.id}`);
    }
    this.agents.set(agent.id, agent);
    console.log(`[manager] registered agent ${agent.id} (${agent.domain})`);
  }

  get(agentId: string): IAgent | undefined {
    return this.agents.get(agentId);
  }

  list(): IAgent[] {
    return [...this.agents.values()];
  }

  /** Phase 4 (item 22): unregister a runtime-registered agent. Returns true if
   * it was present. Boot-loaded agents can also be removed this way, but
   * callers should usually only remove dynamically-registered ones. */
  unregister(agentId: string): boolean {
    const had = this.agents.delete(agentId);
    if (had) console.log(`[manager] unregistered agent ${agentId}`);
    return had;
  }

  private getTaskScope(task: AgentTask): SessionScope | undefined {
    const userId = task.context.userId;
    return userId && task.projectId && task.sessionId ? { userId, projectId: task.projectId, sessionId: task.sessionId } : undefined;
  }

  /**
   * Server-side workspace identity wins over every task-provided root. Routes
   * resolve the project first; this final common-path hydration prevents a
   * direct caller or future route from reintroducing a client-controlled root.
   */
  private async hydrateWorkspace(task: AgentTask): Promise<SessionScope | undefined> {
    const scope = this.getTaskScope(task);
    if (!scope) return undefined;
    let workspace;
    try {
      workspace = await resolveWorkspace(scope.userId, scope.projectId);
    } catch (error) {
      // Historical direct-manager unit fixtures predate durable project
      // identity and intentionally exercise mocked roots. They never run in
      // the HTTP/WS production boundary. Keep that test adapter explicit while
      // rejecting the same unowned task in every non-test process.
      if (process.env.VITEST === 'true') return scope;
      throw error;
    }
    task.projectId = workspace.projectId;
    task.context.projectId = workspace.projectId;
    task.context.userId = workspace.userId;
    task.context.rootPath = workspace.rootPath;
    return ensureOwnedSession({ userId: workspace.userId, projectId: workspace.projectId }, task.sessionId);
  }

  getActiveTasksForScope(scope: TenantScope): AgentTask[] {
    return [...this.activeTasks.values()]
      .map(entry => entry.task)
      .filter(task => {
        const taskScope = this.getTaskScope(task);
        return taskScope?.userId === scope.userId && taskScope.projectId === scope.projectId;
      });
  }

  // The single entry point. Typed chat → send(). Spoken command → send().
  // Gesture → send(). Same shape, same bus, same governance, same tracing.
  async send(task: AgentTask): Promise<void> {
    let scope: SessionScope | undefined;
    try {
      scope = await this.hydrateWorkspace(task);
    } catch (err: any) {
      const fallbackScope = this.getTaskScope(task);
      broadcast(makeEvent('agent:error', {
        agentId: task.agentId,
        taskId: task.id,
        error: 'Workspace access denied',
        recoverable: false,
      }, fallbackScope));
      return;
    }
    const agent = this.agents.get(task.agentId);
    if (!agent) {
      const errEvent = makeEvent('agent:error', {
        agentId: task.agentId,
        taskId: task.id,
        error: `Unknown agent: ${task.agentId}`,
        recoverable: false,
      }, scope);
      broadcast(errEvent);
      return;
    }

    // Phase 3 (item 13): gap-detection — if the agent declares required inputs
    // and any are missing, ask a structured clarifying question through chat
    // BEFORE acting (rather than guessing). The task is suspended (not
    // dispatched) until the user answers; a new task carrying the answer
    // re-dispatches.
    const clarificationGaps = detectGaps(
      task.description,
      task.context as unknown as Record<string, unknown>,
      agent.requiredInputs,
    );
    if (clarificationGaps.length > 0) {
      broadcast(makeEvent('agent:clarify' as never, {
        agentId: agent.id,
        taskId: task.id,
        question: buildClarifyingQuestion(clarificationGaps),
        gaps: clarificationGaps,
        ts: Date.now(),
      }, scope));
      return;
    }

    // Start the trace — one per task, 1:1 with taskId
    startTrace({
      taskId: task.id,
      agentId: agent.id,
      domain: agent.domain,
      executionMode: task.executionMode,
      input: task.description,
      scope,
    });
    // Run 2 — central checkpointing (ONE place, every agent): begin the
    // task checkpoint. Per-tool steps are recorded from toolRegistry.execute.
    checkpointRecorder.beginTask(task.id, agent.id, task.description);
    if (task.context.capabilityEvidence && task.context.capability) {
      const evidence = task.context.capabilityEvidence;
      addToolResult(task.id, {
        name: evidence.name,
        args: { path: evidence.path },
        result: evidence.content.slice(0, 500),
        success: evidence.success,
      });
      addStep(task.id, {
        kind: 'tool-call',
        label: `capability '${evidence.name}' ${evidence.success ? 'succeeded' : 'failed'}`,
        input: { path: evidence.path },
        output: evidence.content.slice(0, 500),
        meta: { capability: task.context.capability.kind, path: evidence.path },
        status: evidence.success ? 'succeeded' : 'failed',
      });
    }
    addStep(task.id, {
      kind: 'llm-call',
      label: `task received — agent=${agent.id} mode=${task.executionMode} origin=${task.origin}`,
      meta: { taskType: task.type, priority: task.priority },
      status: 'succeeded',  // Phase 5: task received and dispatched
    });

    // ── Phase B (Context Manager) — assemble the contextBundle ────────
    // Per directive Section 4: this happens BEFORE the task reaches the
    // agent. The result is attached to the task as an additive optional
    // field. Fail-open: if assembly fails or times out (2s), the task
    // is dispatched with contextBundle === undefined.
    const bundle = await this.assembleContextBundle(task);
    if (bundle) {
      task.contextBundle = bundle;

      // ── Context limit detection ───────────────────────────────────────
      // When the context budget HARD FLOOR is hit (used > max), broadcast
      // task:context-exceeded so the RecoveryPanel can show the user the
      // problem + offer two fixes: (1) switch to a provider with a larger
      // context window, (2) manually pick a provider+model for this agent.
      if (bundle.tokenBudget.used > bundle.tokenBudget.max) {
        const { broadcast, makeEvent } = await import('../ws/events.js');
        const { listProviders } = await import('../provider-registry/registry.js');
        const { getRoutingForAgent } = await import('./agent-routing.js');

        const routing = getRoutingForAgent(agent.id);
        const currentProvider = routing?.providerId ?? 'default';
        const currentModel = routing?.modelId ?? 'default';
        const allProviders = listProviders().filter((p: any) => p.category === 'llm' && p.apiKey);

        broadcast(makeEvent('task:context-exceeded' as any, {
          taskId: task.id,
          agentId: agent.id,
          haltReason: 'Context window exceeded',
          errorMessage: `Context used ${bundle.tokenBudget.used} tokens but the model window is ${bundle.tokenBudget.max}. Context was truncated but may be insufficient.`,
          remediation: 'Switch to a provider with a larger context window, or reduce the amount of context.',
          currentProvider,
          currentModel,
          currentContextWindow: bundle.tokenBudget.max,
          usedTokens: bundle.tokenBudget.used,
          truncated: bundle.tokenBudget.truncated,
          availableAlternatives: allProviders.map((p: any) => ({
            providerId: p.id,
            providerName: p.displayName,
            modelId: p.models[0]?.id ?? '',
            modelName: p.models[0]?.name ?? '',
            contextWindow: p.models[0]?.contextWindow ?? 0,
            isFree: p.models[0]?.costTier === 'free',
          })).filter((a: any) => a.contextWindow > bundle.tokenBudget.used),
        }, scope));
      }
      addStep(task.id, {
        kind: 'llm-call',
        label: `context bundle assembled — used=${bundle.tokenBudget.used}/${bundle.tokenBudget.max} tokens, ${bundle.tokenBudget.truncated.length} source(s) truncated`,
        meta: {
          openFiles: bundle.openFiles.length,
          hasSelection: bundle.selection !== null,
          projectGraphNodes: bundle.projectGraph.length,
          historyTurns: bundle.conversationHistory.length,
          memoryEntries: bundle.relevantMemory.length,
          memoryRetrieval: bundle.relevantMemory.map((memory) => ({
            score: memory.score,
            quality: memory.quality,
            provenance: memory.provenance,
          })),
          truncated: bundle.tokenBudget.truncated,
        },
        status: 'succeeded',  // Phase 5: context assembly succeeded
      });
    } else {
      addStep(task.id, {
        kind: 'llm-call',
        label: `context bundle NOT assembled (fail-open — see assembleContextBundle comment)`,
        status: 'failed',  // Phase 5: context assembly failed (timeout)
      });
    }

    const abort = new AbortController();
    this.activeTasks.set(task.id, { task, abort });

    // agent:start — PDF Section 13
    broadcast(makeEvent('agent:start', {
      agentId: agent.id,
      taskId: task.id,
      taskType: task.type,
      description: task.description,
    }, scope));

    // agent:status — agent is now RUNNING
    broadcast(makeEvent('agent:status', {
      agentId: agent.id,
      status: 'RUNNING',
      trustScore: agent.trustScore,
    }, scope));

    try {
      let lastProgressEmit = 0;
      let errored = false;
      let errorMessage = '';
      // Run 2 — the task's generator (and every tool call inside it) runs
      // with this taskId as the active checkpoint context, so the ONE
      // toolRegistry.execute() site can checkpoint without per-strategy edits.
      for await (const chunk of iterateWithCheckpointTaskId(task.id,
        iterateWithTenantScope(scope, agent.execute(task, abort.signal)))) {
        // agent:chunk — PDF Section 13
        broadcast(makeEvent('agent:chunk', {
          agentId: agent.id,
          taskId: task.id,
          type: chunk.type,
          content: chunk.content,
          meta: chunk.meta,
        }, scope));

        // Throttle progress events to once per 200ms
        const now = Date.now();
        if (now - lastProgressEmit > 200) {
          lastProgressEmit = now;
          broadcast(makeEvent('agent:progress', {
            agentId: agent.id,
            taskId: task.id,
            progress: chunk.type === 'progress' ? Number(chunk.meta?.progress ?? 0) : undefined,
            eta: chunk.meta?.eta as number | undefined,
          }, scope));
        }

        // Don't break on 'done' — let the generator exhaust naturally so
        // any cleanup code AFTER the yield loop (e.g. this.memorize()) runs.
        // The 'done' chunk is just a signal that content streaming is finished.
        if (chunk.type === 'error') {
          // Agent reported an error — update trust score (PDF Section 20 pattern)
          agent.updateTrustScore('failure', 0);
          setOutcome(task.id, 'error', chunk.content);
          // Run 2 — checkpoint: agent-reported error ends the run mid-task;
          // preserve progress for resume.
          checkpointRecorder.markInterrupted(task.id);
          // Run 3 — wire recovery: diagnose the halt and surface the
          // recovery panel (task:recovery-needed) so the user can switch
          // provider and resume from the checkpoint.
          try {
            const diagnostic = diagnoseHalt(task.id, agent.id, new Error(chunk.content));
            broadcast(makeEvent('task:recovery-needed' as any, diagnostic, scope));
          } catch (diagErr: any) {
            console.warn(`[agent-manager] diagnoseHalt failed for ${task.id}:`, diagErr.message);
          }
          errored = true;
          errorMessage = chunk.content;
          break;
        }
      }

      if (errored) {
        broadcast(makeEvent('agent:error', {
          agentId: agent.id,
          taskId: task.id,
          error: errorMessage,
          recoverable: true,
        }, scope));
        completeTrace(task.id, `(error: ${errorMessage})`);
      } else {
        // agent:complete
        broadcast(makeEvent('agent:complete', {
          agentId: agent.id,
          taskId: task.id,
          result: 'ok',
          duration: Date.now() - task.createdAt,
        }, scope));

        // Complete the trace (persists to .traces/runs.jsonl)
        completeTrace(task.id, '(trace captured)');
        // Run 2 — checkpoint: task completed
        checkpointRecorder.completeTask(task.id);

        // Trust score up on success
        agent.updateTrustScore('success', 0.9);
      }
    } catch (err: any) {
      broadcast(makeEvent('agent:error', {
        agentId: agent.id,
        taskId: task.id,
        error: err.message,
        recoverable: true,
      }, scope));
      agent.updateTrustScore('failure', 0);
      setOutcome(task.id, 'error', err.message);
      completeTrace(task.id, `(error: ${err.message})`);
      // Run 2 — checkpoint: the run died mid-task; preserve progress so a
      // resume can pick up from the last succeeded step.
      checkpointRecorder.markInterrupted(task.id);
      // Run 3 — wire recovery: diagnose + surface the recovery panel.
      try {
        const diagnostic = diagnoseHalt(task.id, agent.id, err);
        broadcast(makeEvent('task:recovery-needed' as any, diagnostic, scope));
      } catch (diagErr: any) {
        console.warn(`[agent-manager] diagnoseHalt failed for ${task.id}:`, diagErr.message);
      }
    } finally {
      this.activeTasks.delete(task.id);
      broadcast(makeEvent('agent:status', {
        agentId: agent.id,
        status: 'IDLE',
        trustScore: agent.trustScore,
      }, scope));
    }
  }

  // PDF Section 14 — agent-to-agent communication goes through this too.
  async routeMessage(msg: {
    from: string;
    to: string[];
    type: string;
    payload: Record<string, unknown>;
  }, scope: TenantScope): Promise<void> {
    const event: AgentEvent = makeEvent('meeting:proposal' as any, {
      from: msg.from,
      to: msg.to,
      type: msg.type,
      payload: msg.payload,
    }, scope);
    broadcast(event);
  }

  // ── Agent Relay (directive Section 1.5) ────────────────────────────────
  // Synchronous variant of send(): waits for the agent to finish streaming
  // and returns the concatenated text output + list of files touched.
  //
  // This is purely additive — send() still exists for the existing
  // fire-and-forget chat flow. The relay loop needs the agent's full
  // output before it can ask the orchestrator to review it, so we can't
  // use fire-and-forget here.
  //
  // Per directive Section 6: this method does NOT bypass Ghost Mode.
  // Side-effect-capable agents (Terminal, Operative, Fabrication) still
  // hit the same Ghost Mode approval gate as always — executeAndWait()
  // just collects the chunks that the agent yields.
  async executeAndWait(task: AgentTask): Promise<{
    taskId: string;
    text: string;
    filesTouched: string[];
    error: string | null;
  }> {
    let scope: SessionScope | undefined;
    try {
      scope = await this.hydrateWorkspace(task);
    } catch {
      return { taskId: task.id, text: '', filesTouched: [], error: 'Workspace access denied' };
    }
    const agent = this.agents.get(task.agentId);
    if (!agent) {
      return { taskId: task.id, text: '', filesTouched: [], error: `Unknown agent: ${task.agentId}` };
    }

    // Start the trace
    startTrace({
      taskId: task.id,
      agentId: agent.id,
      domain: agent.domain,
      executionMode: task.executionMode,
      input: task.description,
      scope,
    });
    if (task.context.capabilityEvidence && task.context.capability) {
      const evidence = task.context.capabilityEvidence;
      addToolResult(task.id, {
        name: evidence.name,
        args: { path: evidence.path },
        result: evidence.content.slice(0, 500),
        success: evidence.success,
      });
      addStep(task.id, {
        kind: 'tool-call',
        label: `capability '${evidence.name}' ${evidence.success ? 'succeeded' : 'failed'}`,
        input: { path: evidence.path },
        output: evidence.content.slice(0, 500),
        meta: { capability: task.context.capability.kind, path: evidence.path, via: 'executeAndWait' },
        status: evidence.success ? 'succeeded' : 'failed',
      });
    }
    addStep(task.id, {
      kind: 'llm-call',
      label: `relay task — agent=${agent.id} mode=${task.executionMode} origin=${task.origin}`,
      meta: { taskType: task.type, priority: task.priority, via: 'executeAndWait' },
      status: 'succeeded',  // Phase 5: task received and dispatched
    });

    if (task.context.capabilityUnavailable) {
      const error = task.context.capabilityUnavailable;
      addStep(task.id, {
        kind: 'error',
        label: 'capability unavailable before model execution',
        output: error,
        status: 'failed',
      });
      setOutcome(task.id, 'error', error);
      broadcast(makeEvent('agent:error', {
        agentId: agent.id,
        taskId: task.id,
        voiceOrigin: task.origin === 'voice',
        error,
        recoverable: true,
      }, scope));
      completeTrace(task.id, `(capability unavailable: ${error})`);
      return { taskId: task.id, text: '', filesTouched: [], error };
    }

    // ── Phase B (Context Manager) — assemble the contextBundle ────────
    // Same fail-open behavior as send(). Both call paths get context
    // assembly; the bundle is attached to the same `task.contextBundle`
    // field, so agents reading it don't need to care which dispatch path
    // they came through.
    const bundle = await this.assembleContextBundle(task);
    if (bundle) {
      task.contextBundle = bundle;
      addStep(task.id, {
        kind: 'llm-call',
        label: `context bundle assembled — used=${bundle.tokenBudget.used}/${bundle.tokenBudget.max} tokens, ${bundle.tokenBudget.truncated.length} source(s) truncated`,
        meta: {
          openFiles: bundle.openFiles.length,
          hasSelection: bundle.selection !== null,
          projectGraphNodes: bundle.projectGraph.length,
          historyTurns: bundle.conversationHistory.length,
          memoryEntries: bundle.relevantMemory.length,
          memoryRetrieval: bundle.relevantMemory.map((memory) => ({
            score: memory.score,
            quality: memory.quality,
            provenance: memory.provenance,
          })),
          truncated: bundle.tokenBudget.truncated,
          via: 'executeAndWait',
        },
        status: 'succeeded',  // Phase 5: context assembly succeeded
      });
    } else {
      addStep(task.id, {
        kind: 'llm-call',
        label: `context bundle NOT assembled (fail-open — see assembleContextBundle comment)`,
        meta: { via: 'executeAndWait' },
        status: 'failed',  // Phase 5: context assembly failed (timeout)
      });
    }

    const abort = new AbortController();
    this.activeTasks.set(task.id, { task, abort });

    broadcast(makeEvent('agent:start', {
      agentId: agent.id,
      taskId: task.id,
      voiceOrigin: task.origin === 'voice',
      taskType: task.type,
      description: task.description,
    }, scope));
    broadcast(makeEvent('agent:status', {
      agentId: agent.id,
      status: 'RUNNING',
      trustScore: agent.trustScore,
    }, scope));

    // Voice task descriptions are private transcripts. Their scoped voice:*
    // stream already exposes lifecycle state to the owner, so do not place the
    // transcript-bearing relay milestone event on the generic global channel.
    if (task.origin !== 'voice') {
      broadcast(makeEvent('relay:milestone-start' as any, {
        agentId: agent.id,
        taskId: task.id,
        taskType: task.type,
        description: task.description,
      }, scope));
    }

    const chunks: string[] = [];
    const filesTouched = new Set<string>();
    let error: string | null = null;

    // Run 2 — central checkpointing for the relay path too (same ONE hub).
    checkpointRecorder.beginTask(task.id, agent.id, task.description);

    try {
      for await (const chunk of iterateWithCheckpointTaskId(task.id,
        iterateWithTenantScope(scope, agent.execute(task, abort.signal)))) {
        broadcast(makeEvent('agent:chunk', {
          agentId: agent.id,
          taskId: task.id,
          voiceOrigin: task.origin === 'voice',
          type: chunk.type,
          content: chunk.content,
          meta: chunk.meta,
        }, scope));

        if (chunk.type === 'text' || chunk.type === 'code' || chunk.type === 'done') {
          if (chunk.content) chunks.push(chunk.content);
        }
        if (chunk.type === 'file' && chunk.meta?.path) {
          filesTouched.add(String(chunk.meta.path));
        }
        if (chunk.type === 'error') {
          error = chunk.content;
          agent.updateTrustScore('failure', 0);
          setOutcome(task.id, 'error', chunk.content);
          checkpointRecorder.markInterrupted(task.id);
          break;
        }
      }

      broadcast(makeEvent('agent:complete', {
        agentId: agent.id,
        taskId: task.id,
        voiceOrigin: task.origin === 'voice',
        result: error ? 'error' : 'ok',
        duration: Date.now() - task.createdAt,
      }, scope));
      completeTrace(task.id, error ? `(error: ${error})` : '(relay trace captured)');
      if (error) {
        checkpointRecorder.markInterrupted(task.id);
      } else {
        checkpointRecorder.completeTask(task.id);
      }
      if (!error) agent.updateTrustScore('success', 0.9);
    } catch (err: any) {
      error = err.message;
      broadcast(makeEvent('agent:error', {
        agentId: agent.id,
        taskId: task.id,
        voiceOrigin: task.origin === 'voice',
        error: err.message,
        recoverable: true,
      }, scope));
      agent.updateTrustScore('failure', 0);
      setOutcome(task.id, 'error', err.message);
      completeTrace(task.id, `(error: ${err.message})`);
      checkpointRecorder.markInterrupted(task.id);
    } finally {
      this.activeTasks.delete(task.id);
      broadcast(makeEvent('agent:status', {
        agentId: agent.id,
        status: 'IDLE',
        trustScore: agent.trustScore,
      }, scope));
    }

    return {
      taskId: task.id,
      text: chunks.join(''),
      filesTouched: [...filesTouched],
      error,
    };
  }

  // Ghost Mode integration — agents report findings through the manager
  reportFinding(finding: Parameters<typeof ghostMode.reportFinding>[0]) {
    return ghostMode.reportFinding(finding);
  }
}

export const agentManager = new AgentManager();
