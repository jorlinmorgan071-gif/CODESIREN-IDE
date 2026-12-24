// server/src/orchestration/checkpoint-hooks.ts
// Run 2 — central checkpointing for agent tasks, in ONE place.
//
// Directive: "Put checkpointing in one place (agent manager / strategy
// dispatcher) instead of copying it into each agent. Save after every step:
// goal, step, tool, arguments, result, changed files. Write atomically
// (temp file, then rename). On resume, never repeat a step that already
// succeeded."
//
// This module is the single hub every execution path funnels through:
//   - agentManager.send()/executeAndWait() begin the task checkpoint
//     (goal) and mark it complete/interrupted — so ANY agent gets
//     checkpoints, not just the ones that opted in.
//   - toolRegistry.execute() records every tool call (step id, tool,
//     arguments, result, changed files) through checkpointRecorder — so
//     react/codeact/skills/research all get per-tool checkpoints without
//     each strategy copying the logic.
//
// Storage reuses task-state.ts (server/.task-states/<taskId>.json) with
// atomic persist (temp file + rename).

import { AsyncLocalStorage } from 'node:async_hooks';
import {
  initTaskState,
  loadTaskState,
  stateExists,
  persistStateExport,
} from './task-state.js';

// ── Active-task context (AsyncLocalStorage) ─────────────────────────────
// toolRegistry.execute() needs to know which task a tool call belongs to,
// but its call sites (react, codeact, skills, research) shouldn't each
// thread the taskId through. The agent manager runs each task's generator
// inside checkpointTaskContext(taskId, …) so the ONE execute() site gets
// it from context — zero per-strategy changes.

const checkpointAls = new AsyncLocalStorage<string>();

/** Run fn with taskId as the active checkpoint context. */
export function runWithCheckpointTaskId<T>(taskId: string, fn: () => T): T {
  return checkpointAls.run(taskId, fn);
}

/** The active task id for checkpointing, or null outside a task run. */
export function getActiveCheckpointTaskId(): string | null {
  return checkpointAls.getStore() ?? null;
}

/**
 * Drive an agent generator with taskId as the active checkpoint context —
 * same per-next() wrapping pattern as tenancy's iterateWithTenantScope so
 * AsyncLocalStorage correctly covers lazily-resumed generators.
 */
export async function* iterateWithCheckpointTaskId<T>(
  taskId: string,
  generator: AsyncGenerator<T>,
): AsyncGenerator<T> {
  while (true) {
    const result = await runWithCheckpointTaskId(taskId, () => generator.next());
    if (result.done) return;
    yield result.value;
  }
}

// ── Checkpoint step shape (additive fields on TaskStep) ─────────────────

export interface CheckpointStep {
  id: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  result?: string;
  changedFiles?: string[];
  status: 'planned' | 'running' | 'succeeded' | 'failed';
  startedAt?: number;
  completedAt?: number;
}

// The persisted state we read/write — TaskState extended with the
// checkpoint step fields above (additive, JSON-compatible).
type CheckpointTaskState = NonNullable<ReturnType<typeof loadTaskState>> & {
  steps: CheckpointStep[];
};

// ── checkpointRecorder — the one recorder every execution path uses ─────

class CheckpointRecorder {
  /**
   * Begin checkpointing for a task if none exists yet (called from
   * agentManager.send/executeAndWait — the single choke point every agent
   * task passes through). Idempotent: an existing state file is reused so
   * resumed tasks keep their earlier checkpoints.
   */
  beginTask(taskId: string, agentId: string, goal: string): void {
    if (stateExists(taskId)) return;  // resumed task — keep existing checkpoints
    initTaskState({ taskId, agentId, goal, steps: [] });
    console.log(`[checkpoint] begin task ${taskId} (agent=${agentId})`);
  }

  /** Record a tool call start (step running, tool + arguments saved). */
  toolCall(taskId: string, stepId: string, tool: string, args: Record<string, unknown>): void {
    const state = loadTaskState(taskId) as CheckpointTaskState | null;
    if (!state) return;
    let step: CheckpointStep | undefined = (state.steps as CheckpointStep[]).find((s) => s.id === stepId);
    if (!step) {
      const created: CheckpointStep = { id: stepId, status: 'running', startedAt: Date.now() };
      state.steps.push(created);
      step = created;
    }
    step.tool = tool;
    step.arguments = args;
    step.status = 'running';
    step.startedAt = step.startedAt ?? Date.now();
    state.updatedAt = Date.now();
    persistStateExport(state);
  }

  /** Record a tool result (step succeeded/failed, result + changed files). */
  toolResult(taskId: string, stepId: string, result: {
    content: string;
    success: boolean;
    changedFiles?: string[];
  }): void {
    const state = loadTaskState(taskId) as CheckpointTaskState | null;
    if (!state) return;
    const step = state.steps.find((s) => s.id === stepId);
    if (!step) return;
    step.status = result.success ? 'succeeded' : 'failed';
    step.result = result.content.slice(0, 2000);
    if (result.changedFiles && result.changedFiles.length > 0) {
      step.changedFiles = result.changedFiles;
      state.changedArtifacts = [...new Set([...(state.changedArtifacts ?? []), ...result.changedFiles])];
    }
    step.completedAt = Date.now();
    state.updatedAt = Date.now();
    persistStateExport(state);
  }

  /**
   * Next step id for this task — never a step that already succeeded
   * (the resume rule). Returns 'step-1' for a fresh task.
   */
  nextStep(taskId: string): string {
    const state = loadTaskState(taskId) as CheckpointTaskState | null;
    if (!state) return 'step-1';
    const last = state.steps
      .map((s) => Number(/^step-(\d+)$/.exec(s.id)?.[1] ?? 0))
      .reduce((a, b) => Math.max(a, b), 0);
    return `step-${last + 1}`;
  }

  /** Mark a task completed. */
  completeTask(taskId: string, finalOutput?: string): void {
    const state = loadTaskState(taskId) as CheckpointTaskState | null;
    if (!state) return;
    state.status = 'completed';
    state.completedAt = Date.now();
    state.updatedAt = Date.now();
    state.interruptedAtStep = null;
    if (finalOutput) state.finalOutput = finalOutput.slice(0, 5000);
    persistStateExport(state);
  }

  /** Mark a task interrupted (crash/kill detection on next boot). */
  markInterrupted(taskId: string): void {
    const state = loadTaskState(taskId) as CheckpointTaskState | null;
    if (!state) return;
    const runningIdx = state.steps.findIndex((s) => s.status === 'running');
    state.interruptedAtStep = runningIdx >= 0 ? runningIdx : null;
    state.status = 'interrupted';
    state.updatedAt = Date.now();
    persistStateExport(state);
  }
}

export const checkpointRecorder = new CheckpointRecorder();
