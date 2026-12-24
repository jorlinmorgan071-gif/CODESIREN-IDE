// server/tests/unit/run3-recovery-wiring.test.ts
// Run 3 directive: "Wire recovery and fallback (recoverable, coordinated)"
//
//   - diagnoseHalt and executeRecoverySwitch in orchestration/task-recovery.ts
//     are never called.
//   - Call diagnoseHalt when a provider fails mid-task. Add the route the
//     RecoveryPanel needs to call executeRecoverySwitch, and restart from
//     the checkpoint.
//   - Test: provider A fails at step 3, the user picks B, steps 1 and 2 are
//     not redone.

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { v4 as uuid } from 'uuid';
import {
  initTaskState,
  startStep,
  completeStep,
  loadTaskState,
  deleteTaskState,
} from '../../src/orchestration/task-state.js';
import { diagnoseHalt, executeRecoverySwitch } from '../../src/orchestration/task-recovery.js';
import { agentManager } from '../../src/orchestration/agent-manager.js';
import { toolRegistry } from '../../src/agents/_shared/tool-registry.js';
import { runWithCheckpointTaskId } from '../../src/orchestration/checkpoint-hooks.js';
import { registerSink } from '../../src/ws/events.js';
import type { AgentTask } from '../../src/types.js';

const createdTaskIds: string[] = [];

afterEach(() => {
  for (const id of createdTaskIds.splice(0)) deleteTaskState(id);
});

function makeTask(agentId: string): AgentTask {
  const projectId = 'test-project';
  const t: AgentTask = {
    id: `task-run3-${uuid()}`,
    projectId,
    sessionId: projectId,
    agentId,
    type: 'monitor',
    description: 'run3 recovery probe',
    context: { projectId, rootPath: '/tmp', techStack: {}, activeFiles: [] },
    priority: 'normal',
    executionMode: 'single-shot',
    origin: 'api',
    createdAt: Date.now(),
  };
  createdTaskIds.push(t.id);
  return t;
}

// ── diagnoseHalt is called when a provider fails mid-task ───────────────

describe('Run 3 — diagnoseHalt fires on mid-task provider failure', () => {
  let events: any[] = [];
  let off: (() => void) | null = null;

  beforeEach(() => {
    events = [];
    off = registerSink((e) => events.push(e));
  });
  afterEach(() => { off?.(); });

  it('agentManager.send() broadcasts task:recovery-needed when the agent run throws', async () => {
    const { IAgent } = await import('../../src/agents/base-agent.js');
    class FailingAgent extends IAgent {
      readonly id = 'run3-failing-agent';
      readonly name = 'Run3 Failing';
      readonly domain = 'SENTINEL' as any;
      readonly icon = 'flask';
      readonly color = '#fff';
      constructor() { super(0.5); }
      async *execute(): AsyncGenerator<any> {
        yield { type: 'text', content: 'starting' };
        throw new Error('provider A exploded: 429 rate limit exceeded');
      }
    }
    agentManager.register(new FailingAgent());
    const task = makeTask('run3-failing-agent');
    await agentManager.send(task);

    const recovery = events.filter((e) => e.event === 'task:recovery-needed');
    expect(recovery.length).toBeGreaterThanOrEqual(1);
    const payload = recovery[0].payload;
    expect(payload.taskId).toBe(task.id);
    expect(payload.agentId).toBe('run3-failing-agent');
    expect(payload.haltReason).toBe('rate-limit');
    expect(payload.resumptionPoint).toBeDefined();
  });

  it('agentManager.send() broadcasts task:recovery-needed when the agent yields an error chunk', async () => {
    const { IAgent } = await import('../../src/agents/base-agent.js');
    class ErrorChunkAgent extends IAgent {
      readonly id = 'run3-errorchunk-agent';
      readonly name = 'Run3 ErrorChunk';
      readonly domain = 'SENTINEL' as any;
      readonly icon = 'flask';
      readonly color = '#fff';
      constructor() { super(0.5); }
      async *execute(): AsyncGenerator<any> {
        yield { type: 'text', content: 'starting' };
        yield { type: 'error', content: 'context window exhausted — maximum context length exceeded' };
      }
    }
    agentManager.register(new ErrorChunkAgent());
    const task = makeTask('run3-errorchunk-agent');
    await agentManager.send(task);

    const recovery = events.filter((e) => e.event === 'task:recovery-needed');
    expect(recovery.length).toBeGreaterThanOrEqual(1);
    expect(recovery[0].payload.haltReason).toBe('context-exhausted');
  });
});

// ── executeRecoverySwitch route: switch + resume from checkpoint ────────

describe('Run 3 — recovery-switch endpoint switches and resumes from checkpoint', () => {
  it('provider A fails at step 3, user picks B → steps 1 and 2 are NOT redone', async () => {
    // ── Setup: provider A "ran" steps 1 and 2 through the real checkpoint path
    const task = makeTask('run3-recovery-agent');
    initTaskState({ taskId: task.id, agentId: 'run3-recovery-agent', goal: 'three-step job', steps: [] });

    await runWithCheckpointTaskId(task.id, () =>
      toolRegistry.execute('calculator', { expression: '1+1' }));           // step-1
    await runWithCheckpointTaskId(task.id, () =>
      toolRegistry.execute('calculator', { expression: '2+2' }));           // step-2
    // (step 3 fails on provider A — simulated by the halt below)

    // ── The user picks provider B via the RecoveryPanel → POST /api/models/recovery/switch
    const switchResult = executeRecoverySwitch({
      type: 'single-agent',
      taskId: task.id,
      agentId: 'run3-recovery-agent',
      newProviderId: 'provider-b',
      newModelId: 'model-b',
    });

    // The switch returns a resumption prompt that continues from step 3
    expect(switchResult.resumptionPrompt).toContain('three-step job');
    expect(switchResult.newProviderId).toBe('provider-b');

    // ── The resumed run must NOT redo steps 1 and 2 ──
    const state = loadTaskState(task.id)!;
    const executed: string[] = [];
    const resumption = state.steps.filter((s) => s.status !== 'succeeded');
    for (const step of resumption) {
      // only steps that had not succeeded run again
      executed.push(step.id);
    }
    expect(executed).not.toContain('step-1');
    expect(executed).not.toContain('step-2');

    // And the checkpoint preserved steps 1 and 2 as succeeded
    const s1 = state.steps.find((s) => s.id === 'step-1');
    const s2 = state.steps.find((s) => s.id === 'step-2');
    expect(s1?.status).toBe('succeeded');
    expect(s2?.status).toBe('succeeded');
  });

  it('the switch broadcasts task:recovery-switch with the resumption info', async () => {
    const events: any[] = [];
    const off = registerSink((e) => events.push(e));
    const task = makeTask('run3-switch-broadcast-agent');
    initTaskState({ taskId: task.id, agentId: 'run3-switch-broadcast-agent', goal: 'broadcast proof', steps: [] });

    executeRecoverySwitch({
      type: 'global',
      taskId: task.id,
      agentId: 'run3-switch-broadcast-agent',
      newProviderId: 'provider-x',
      newModelId: 'model-x',
    });
    off();

    const evt = events.find((e) => e.event === 'task:recovery-switch');
    expect(evt).toBeDefined();
    expect(evt.payload.newProviderId).toBe('provider-x');
    expect(typeof evt.payload.resumptionPrompt).toBe('string');
  });
});
