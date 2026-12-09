// server/src/agents/dynamic.ts
// Phase 4 (item 22): dynamic runtime agent registration.
//
// A DynamicAgent is created at runtime from a definition (id, name, domain,
// systemPrompt) + registered via agentManager.register — immediately routable
// without a restart. Its execute() streams a real LLM response using the
// systemPrompt (the same modelRouter path other agents use), with the unified
// persona (item 19) prepended so dynamic agents share the core identity.
//
// Exit gate: "a runtime-registered agent is routable without restart."

import { modelRouter } from '../orchestration/model-router.js';
import { IAgent } from './base-agent.js';
import { UNIFIED_PERSONA } from '../orchestrator/persona.js';
import type { AgentTask, AgentChunk, AgentDomain } from '../types.js';

export interface DynamicAgentDef {
  /** Unique agent id, kebab-case (e.g. 'release-notes-agent'). */
  id: string;
  /** Display name (e.g. 'Release Notes Agent'). */
  name: string;
  domain: AgentDomain;
  /** The role-specific system prompt (the unified persona is prepended). */
  systemPrompt: string;
  /** Lucide icon name (default 'bot'). */
  icon?: string;
  /** Hex color (default '#6366F1'). */
  color?: string;
}

/** Validate a dynamic agent definition before registration. */
export function validateAgentDef(def: Partial<DynamicAgentDef>): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!def.id || !/^[a-z0-9][a-z0-9-]*$/.test(def.id)) {
    issues.push('id must be kebab-case (lowercase letters/digits/hyphens, no leading hyphen)');
  }
  if (!def.name || def.name.trim().length < 2) {
    issues.push('name is required (min 2 chars)');
  }
  if (!def.systemPrompt || def.systemPrompt.trim().length < 10) {
    issues.push('systemPrompt is required (min 10 chars)');
  }
  if (def.domain === undefined || def.domain === null) {
    issues.push('domain is required');
  }
  return { valid: issues.length === 0, issues };
}

/** A runtime-registered agent. Constructed from a DynamicAgentDef; routable
 * immediately after agentManager.register(). */
export class DynamicAgent extends IAgent {
  readonly id: string;
  readonly name: string;
  readonly domain: AgentDomain;
  readonly icon: string;
  readonly color: string;
  private readonly customPrompt: string;

  constructor(def: DynamicAgentDef) {
    super(0.8);
    this.id = def.id;
    this.name = def.name;
    this.domain = def.domain;
    this.icon = def.icon ?? 'bot';
    this.color = def.color ?? '#6366F1';
    // Prepend the unified persona (item 19) so dynamic agents share the core.
    this.customPrompt = `${UNIFIED_PERSONA}\n\n${def.systemPrompt}`;
  }

  async *execute(task: AgentTask, signal: AbortSignal): AsyncGenerator<AgentChunk> {
    try {
      const stream = modelRouter.stream({
        agentId: this.id,
        domain: this.domain,
        messages: [
          { role: 'system', content: this.customPrompt },
          { role: 'user', content: task.description },
        ],
        executionMode: task.executionMode,
      });
      for await (const chunk of stream) {
        if (signal.aborted) break;
        if (chunk.delta) yield { type: 'text', content: chunk.delta };
      }
      yield { type: 'done', content: '' };
    } catch (err: any) {
      yield { type: 'error', content: err.message ?? 'dynamic agent failed' };
    }
  }
}
