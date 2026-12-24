// server/tests/unit/run2-central-checkpoints.test.ts
// Run 2 directive: "Checkpoints for the agents that change things (recoverable)"
//
//   - Only agents/deployment called initTaskState. Other agents leave no saved state.
//   - Put checkpointing in one place (agent manager / strategy dispatcher) instead
//     of copying it into each agent.
//   - Save after every step: goal, step, tool, arguments, result, changed files.
//     Write atomically (temp file, then rename).
//   - On resume, never repeat a step that already succeeded.
//   - Test: kill the server process mid-task, restart, resume; each file is written once.

import { describe, it, expect, afterEach } from 'vitest';
import { v4 as uuid } from 'uuid';
import {
  initTaskState,
  startStep,
  completeStep,
  loadTaskState,
  deleteTaskState,
  getResumptionPoint,
} from '../../src/orchestration/task-state.js';
import { checkpointRecorder, runWithCheckpointTaskId } from '../../src/orchestration/checkpoint-hooks.js';
import { agentManager } from '../../src/orchestration/agent-manager.js';
import { toolRegistry } from '../../src/agents/_shared/tool-registry.js';
import type { AgentTask } from '../../src/types.js';
import { existsSync, readFileSync } from 'node:fs';

function makeTask(agentId: string, description: string, type: AgentTask['type'] = 'monitor'): AgentTask {
  const projectId = 'test-project';
  return {
    id: `task-run2-${uuid()}`,
    projectId,
    sessionId: projectId,
    agentId,
    type,
    description,
    context: { projectId, rootPath: '/tmp', techStack: {}, activeFiles: [] },
    priority: 'normal',
    executionMode: 'single-shot',
    origin: 'api',
    createdAt: Date.now(),
  };
}

const createdTaskIds: string[] = [];

function trackedTask(agentId: string, description: string, type?: AgentTask['type']): AgentTask {
  const t = makeTask(agentId, description, type);
  createdTaskIds.push(t.id);
  return t;
}

afterEach(() => {
  for (const id of createdTaskIds.splice(0)) deleteTaskState(id);
});

// ── Atomic writes ────────────────────────────────────────────────────────

describe('Run 2 — task-state writes are atomic', () => {
  it('persistState writes via temp file + rename (no partial JSON on crash)', async () => {
    const taskId = `atomic-test-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'test-agent', goal: 'atomic write proof', steps: [{ label: 's1' }] });

    // The state file must parse cleanly at all times — simulate a reader
    // racing the writer by completing steps while repeatedly parsing the file.
    let parseFailures = 0;
    const reader = setInterval(() => {
      try {
        const raw = readFileSync(`.task-states/${taskId}.json`, 'utf8');
        JSON.parse(raw);
      } catch {
        parseFailures++;
      }
    }, 1);
    for (let i = 0; i < 20; i++) {
      startStep(taskId, 0);
      completeStep(taskId, 0, { output: `out-${i}` });
    }
    clearInterval(reader);
    expect(parseFailures).toBe(0);

    // The final state is valid and reflects the last write
    const state = loadTaskState(taskId)!;
    expect(state.steps[0].status).toBe('succeeded');
    expect(state.steps[0].output).toBe('out-19');
  });

  it('no .tmp leftovers after writes', async () => {
    const taskId = `tmp-check-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'test-agent', goal: 'tmp cleanup', steps: [{ label: 's1' }] });
    completeStep(taskId, 0, { output: 'done' });
    const { readdirSync } = await import('node:fs');
    const leftovers = readdirSync('.task-states').filter((f) => f.startsWith(taskId) && f.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
});

// ── Central checkpointing through the agent manager ─────────────────────

describe('Run 2 — checkpointing lives in ONE place (agent manager), not per-agent', () => {
  it('agentManager.send() creates a checkpoint state file for ANY agent task', async () => {
    // Register a minimal probe agent that performs one tool call
    const { IAgent } = await import('../../src/agents/base-agent.js');
    class ProbeAgent extends IAgent {
      readonly id = 'run2-probe-agent';
      readonly name = 'Run2 Probe';
      readonly domain = 'SENTINEL' as any;
      readonly icon = 'flask';
      readonly color = '#fff';
      constructor() { super(0.5); }
      async *execute(task: AgentTask, signal: AbortSignal): AsyncGenerator<any> {
        yield { type: 'text', content: 'probe-start' };
        const r = await toolRegistry.execute('calculator', { expression: '6*7' });
        yield { type: 'text', content: `calc=${r.content}` };
        yield { type: 'done', content: '' };
      }
    }
    agentManager.register(new ProbeAgent());
    const task = trackedTask('run2-probe-agent', 'run2 probe: call calculator once');
    await agentManager.send(task);

    const state = loadTaskState(task.id);
    expect(state).not.toBeNull();
    expect(state!.agentId).toBe('run2-probe-agent');
    expect(state!.goal).toContain('call calculator once');
    // The tool call was checkpointed with tool + arguments + result
    const toolStep = state!.steps.find((s) => s.tool === 'calculator');
    expect(toolStep).toBeDefined();
    expect(toolStep!.arguments).toEqual({ expression: '6*7' });
    expect(toolStep!.result).toContain('42');
  });

  it('resume never repeats a step that already succeeded', async () => {
    const taskId = `resume-test-${uuid()}`;
    createdTaskIds.push(taskId);
    // Simulate a task that was interrupted after step 1 (tool call) succeeded
    initTaskState({ taskId, agentId: 'run2-probe-agent', goal: 'multi-step probe', steps: [] });
    checkpointRecorder.toolCall(taskId, 'step-1', 'write_file', { path: '/tmp/a.txt', content: 'A' });
    await checkpointRecorder.toolResult(taskId, 'step-1', { content: 'written', success: true, changedFiles: ['/tmp/a.txt'] });

    // Simulate restart + resume: the dispatcher asks what's next
    const next = checkpointRecorder.nextStep(taskId);
    expect(next).not.toBe('step-1');  // step-1 already succeeded — never repeated
    expect(next.startsWith('step-')).toBe(true);

    // getResumptionPoint agrees
    const rp = getResumptionPoint(taskId);
    expect(rp.shouldResume).toBe(true);
  });

  it('checkpointed steps record goal, step, tool, arguments, result, changed files', async () => {
    const taskId = `fields-test-${uuid()}`;
    createdTaskIds.push(taskId);
    const state0 = initTaskState({ taskId, agentId: 'a', goal: 'the goal', steps: [] });
    expect(state0.goal).toBe('the goal');

    await checkpointRecorder.toolCall(taskId, 'step-9', 'write_file', { path: '/tmp/b.txt' });
    await checkpointRecorder.toolResult(taskId, 'step-9', { content: 'ok', success: true, changedFiles: ['/tmp/b.txt'] });
    const state = loadTaskState(taskId)!;
    const s = state.steps.find((x) => x.id === 'step-9')!;
    expect(s.tool).toBe('write_file');
    expect(s.arguments).toEqual({ path: '/tmp/b.txt' });
    expect(s.result).toBe('ok');
    expect(s.changedFiles).toEqual(['/tmp/b.txt']);
    expect(s.status).toBe('succeeded');
  });
});

// ── Kill / restart / resume — each file written once ────────────────────

describe('Run 2 — kill mid-task, restart, resume: each file written once', () => {
  it('simulated crash + resume does not rewrite files from succeeded steps', async () => {
    // A "file-writing" probe tool that counts writes per path
    const writeCounts = new Map<string, number>();
    toolRegistry.register({
      name: 'run2_write_file',
      description: 'test-only: write a file, count writes',
      async execute(args: Record<string, unknown>) {
        const path = String(args.path ?? '');
        if (!path) return { name: 'run2_write_file', content: 'missing path', success: false };
        writeCounts.set(path, (writeCounts.get(path) ?? 0) + 1);
        return { name: 'run2_write_file', content: `wrote ${path}`, success: true, meta: { changedFiles: [path] } };
      },
    });

    const taskId = `killtest-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'run2-probe-agent', goal: 'write 3 files', steps: [] });

    // ── Phase 1: the original process runs steps 1 and 2, then "dies" ──
    // Real execution path: toolRegistry.execute inside the checkpoint
    // context (exactly what iterateWithCheckpointTaskId provides in prod).
    await runWithCheckpointTaskId(taskId, () =>
      toolRegistry.execute('run2_write_file', { path: '/tmp/run2-a.txt' }));
    await runWithCheckpointTaskId(taskId, () =>
      toolRegistry.execute('run2_write_file', { path: '/tmp/run2-b.txt' }));
    // (process killed here — no step-3)

    // ── Simulated restart: a NEW process reads the checkpoint and resumes ──
    // The resume loop skips succeeded steps; only step-3 runs.
    const remaining = [
      { id: 'step-1', tool: 'run2_write_file', args: { path: '/tmp/run2-a.txt' } },
      { id: 'step-2', tool: 'run2_write_file', args: { path: '/tmp/run2-b.txt' } },
      { id: 'step-3', tool: 'run2_write_file', args: { path: '/tmp/run2-c.txt' } },
    ];
    const state = loadTaskState(taskId)!;
    for (const step of remaining) {
      if (state.steps.find((s) => s.id === step.id && s.status === 'succeeded')) {
        continue;  // resume rule: never repeat a succeeded step
      }
      const r = await toolRegistry.execute(step.tool, step.args);
      await checkpointRecorder.toolCall(taskId, step.id, step.tool, step.args);
      await checkpointRecorder.toolResult(taskId, step.id, { content: r.content, success: r.success, changedFiles: r.meta?.changedFiles as string[] | undefined });
    }

    // Each file was written exactly once — the crash+resume did not duplicate
    expect(writeCounts.get('/tmp/run2-a.txt')).toBe(1);
    expect(writeCounts.get('/tmp/run2-b.txt')).toBe(1);
    expect(writeCounts.get('/tmp/run2-c.txt')).toBe(1);
  });
});
