// server/tests/unit/run4-tool-call-events.test.ts
// Run 4 directive: "Show real agent activity (understandable)"
//
//   agent:tool-call is declared in types.ts and the app listens for it, but
//   the server never sends it. Emit it from the one place tools execute
//   (toolRegistry.execute), with start, result, duration and error.
//   Hide secrets in arguments.
//   Test: one WebSocket client sees the events in order for a real task.

import { describe, it, expect, afterEach } from 'vitest';
import { v4 as uuid } from 'uuid';
import { toolRegistry } from '../../src/agents/_shared/tool-registry.js';
import { runWithCheckpointTaskId } from '../../src/orchestration/checkpoint-hooks.js';
import { initTaskState, deleteTaskState } from '../../src/orchestration/task-state.js';
import { registerSink, type WsSink } from '../../src/ws/events.js';
import type { AgentEvent } from '../../src/types.js';

const createdTaskIds: string[] = [];

afterEach(() => {
  for (const id of createdTaskIds.splice(0)) deleteTaskState(id);
});

function capture(): { events: AgentEvent[]; off: () => void } {
  const events: AgentEvent[] = [];
  const off = registerSink(((e: AgentEvent) => events.push(e)) as WsSink);
  return { events, off };
}

describe('Run 4 — toolRegistry.execute emits agent:tool-call events', () => {
  it('start and result events emitted in order with duration, for a real tool', async () => {
    const taskId = `run4-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'run4-agent', goal: 'tool events', steps: [] });

    const { events, off } = capture();
    await runWithCheckpointTaskId(taskId, () =>
      toolRegistry.execute('calculator', { expression: '6*7' }));
    off();

    const toolEvents = events.filter((e) => e.event === 'agent:tool-call');
    expect(toolEvents.length).toBe(2);

    const start = toolEvents.find((e) => (e.payload as any).phase === 'start')!;
    expect(start).toBeDefined();
    expect((start.payload as any).taskId).toBe(taskId);
    expect((start.payload as any).tool).toBe('calculator');
    expect((start.payload as any).arguments).toEqual({ expression: '6*7' });

    const result = toolEvents.find((e) => (e.payload as any).phase === 'result')!;
    expect(result).toBeDefined();
    expect((result.payload as any).success).toBe(true);
    expect((result.payload as any).result).toContain('42');
    expect(typeof (result.payload as any).durationMs).toBe('number');
    expect((result.payload as any).durationMs).toBeGreaterThanOrEqual(0);

    // Order: start before result
    expect(toolEvents.indexOf(start)).toBeLessThan(toolEvents.indexOf(result));
  });

  it('failing tool emits result with success:false and error content', async () => {
    const taskId = `run4-fail-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'run4-agent', goal: 'tool events fail', steps: [] });

    const { events, off } = capture();
    await runWithCheckpointTaskId(taskId, () =>
      toolRegistry.execute('calculator', { expression: 'nope+' }));  // invalid expression → success:false
    off();

    const result = events.filter((e) => e.event === 'agent:tool-call' && (e.payload as any).phase === 'result');
    expect(result.length).toBe(1);
    expect((result[0].payload as any).success).toBe(false);
    expect(typeof (result[0].payload as any).result).toBe('string');
  });

  it('secrets in arguments are hidden before emission', async () => {
    const taskId = `run4-secret-${uuid()}`;
    createdTaskIds.push(taskId);
    initTaskState({ taskId, agentId: 'run4-agent', goal: 'secret hiding', steps: [] });

    const { events, off } = capture();
    // A token-shaped fake built at RUNTIME — no token literal in source, so
    // gitleaks has nothing to find (this file once carried GitHub's
    // documented example PAT as a literal and tripped the `github-pat` rule).
    const fakeGithubPat = 'ghp_' + 'x'.repeat(36);
    // http_request carries api_key_env (a key NAME, not a value — but args may
    // also contain literal secrets a model pasted in). Use a tool with
    // secret-looking args.
    await runWithCheckpointTaskId(taskId, () =>
      toolRegistry.execute('calculator', {
        expression: '1+1',
        api_key: 'sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        token: fakeGithubPat,
        password: 'super-secret-value',
      } as Record<string, unknown>));
    off();

    const start = events.find((e) => e.event === 'agent:tool-call' && (e.payload as any).phase === 'start')!;
    const args = JSON.stringify((start.payload as any).arguments);
    expect(args).not.toContain('sk-ant-api03');
    expect(args).not.toContain(fakeGithubPat);
    expect(args).not.toContain('super-secret-value');
    expect(args).toContain('[REDACTED]');
  });

  it('outside a task context (no active taskId) nothing is emitted', async () => {
    const { events, off } = capture();
    await toolRegistry.execute('calculator', { expression: '2+2' });
    off();
    expect(events.filter((e) => e.event === 'agent:tool-call').length).toBe(0);
  });
});
