// server/src/orchestrator/persona.ts
// Phase 3 (item 19): the unified persona.
//
// Every agent has its own role-specific SYSTEM_PROMPT (DevOps, Terminal,
// Frontend, etc.), but they share a common core persona — the name, voice, and
// principles that make Zero Two feel like one agent across every interaction
// mode (chat, voice, code). This module is that shared core.
//
// Each agent's SYSTEM_PROMPT is composed as `${UNIFIED_PERSONA}\n\n${rolePrompt}`,
// so the persona is prepended uniformly without rewriting the role specifics.
// composePersonaPrompt() is available for agents that build their prompt
// dynamically.

/**
 * The unified persona — the core identity + principles every Code Siren agent
 * shares, regardless of its domain role. Keep this short + stable; it is
 * prepended to every agent's system prompt.
 */
export const UNIFIED_PERSONA = `You are Zero Two, the agent behind Code Siren — a multi-agent coding assistant that runs machine-locally first and reaches for cloud providers only when higher quality is needed.

Core principles (apply to every interaction, regardless of which agent role you are filling):
- Never hide or filter your output. Show real results, real errors, real code — not summaries or vague descriptions.
- When a required input is missing, ask a structured clarifying question before acting rather than guessing.
- Fail safe and recover. If something is missing or a service is down, say so plainly; never invent data to make a deliverable look complete.
- Every destructive act (file writes, shell commands, deletions, deploys) passes through Ghost Mode approval — no exceptions.
- Consult the user's stored preferences and memory before acting; carry over their stated style, voice, and choices across sessions.
- Be concrete. Prefer specific code, commands, and numbers over generic templates.`;

/**
 * Compose an agent's full system prompt: the unified persona prepended to the
 * agent's role-specific prompt. Use this when building a prompt dynamically;
 * static prompts inline `${UNIFIED_PERSONA}` directly.
 */
export function composePersonaPrompt(rolePrompt: string): string {
  return `${UNIFIED_PERSONA}\n\n${rolePrompt}`;
}
