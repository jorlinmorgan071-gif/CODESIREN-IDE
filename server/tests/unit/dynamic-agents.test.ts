// server/tests/unit/dynamic-agents.test.ts
// Phase 4 (item 22): dynamic runtime agent registration.
//
// Tests validateAgentDef, the DynamicAgent class, agentManager.register/unregister
// (routable without restart — the exit gate), + the POST /api/agents/register +
// DELETE /api/agents/:id routes.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express from 'express';
import http from 'node:http';
import { agentsRouter } from '../../src/routes/agents.js';
import { signToken } from '../../src/auth/jwt.js';
import { agentManager } from '../../src/orchestration/agent-manager.js';
import { DynamicAgent, validateAgentDef, type DynamicAgentDef } from '../../src/agents/dynamic.js';

const PORT = 3122;
const BASE = `http://localhost:${PORT}/api/agents`;
let server: http.Server;
let token: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/agents', agentsRouter);
  await new Promise<void>((r) => { server = app.listen(PORT, () => r()); });
  const userId = `dyn-agent-tester-${Date.now()}`;
  token = signToken({ id: userId, email: 'dyn@test.local', name: 'Dyn Tester', plan: 'free' } as any);
});

afterAll(async () => { if (server) await new Promise<void>((r) => server.close(() => r())); });

describe('Phase 4 (item 22): validateAgentDef', () => {
  it('accepts a valid definition', () => {
    const v = validateAgentDef({ id: 'release-notes-agent', name: 'Release Notes', domain: 'DOCUMENTATION', systemPrompt: 'You write release notes from commits.' });
    expect(v.valid).toBe(true);
    expect(v.issues).toEqual([]);
  });

  it('rejects a non-kebab-case id', () => {
    const v = validateAgentDef({ id: 'Bad ID!', name: 'X', domain: 'DOCUMENTATION', systemPrompt: 'You are a test agent.' });
    expect(v.valid).toBe(false);
    expect(v.issues.some((i) => i.includes('kebab'))).toBe(true);
  });

  it('rejects a too-short systemPrompt', () => {
    const v = validateAgentDef({ id: 'ok-id', name: 'X', domain: 'DOCUMENTATION', systemPrompt: 'short' });
    expect(v.valid).toBe(false);
    expect(v.issues.some((i) => i.includes('systemPrompt'))).toBe(true);
  });

  it('rejects a missing name', () => {
    const v = validateAgentDef({ id: 'ok-id', name: '', domain: 'DOCUMENTATION', systemPrompt: 'You are a test agent.' });
    expect(v.valid).toBe(false);
    expect(v.issues.some((i) => i.includes('name'))).toBe(true);
  });
});

describe('Phase 4 (item 22): register/unregister — routable without restart', () => {
  const testId = `dyn-test-${Date.now()}`;

  afterEach(() => { agentManager.unregister(testId); });

  it('a DynamicAgent is immediately routable after register (exit gate)', () => {
    const def: DynamicAgentDef = { id: testId, name: 'Dyn Test', domain: 'DOCUMENTATION', systemPrompt: 'You are a test agent that echoes.' };
    expect(agentManager.get(testId)).toBeUndefined();
    agentManager.register(new DynamicAgent(def));
    const got = agentManager.get(testId);
    expect(got).toBeDefined();                  // routable
    expect(got?.name).toBe('Dyn Test');
    expect(agentManager.list().map((a) => a.id)).toContain(testId);
  });

  it('register throws if the id is already registered', () => {
    const def: DynamicAgentDef = { id: testId, name: 'Dyn Test', domain: 'DOCUMENTATION', systemPrompt: 'You are a test agent.' };
    agentManager.register(new DynamicAgent(def));
    expect(() => agentManager.register(new DynamicAgent(def))).toThrow(/already registered/);
  });

  it('unregister removes the agent', () => {
    const def: DynamicAgentDef = { id: testId, name: 'Dyn Test', domain: 'DOCUMENTATION', systemPrompt: 'You are a test agent.' };
    agentManager.register(new DynamicAgent(def));
    expect(agentManager.unregister(testId)).toBe(true);
    expect(agentManager.get(testId)).toBeUndefined();
  });

  it('unregister returns false for a never-registered id', () => {
    expect(agentManager.unregister('never-registered-id')).toBe(false);
  });
});

describe('Phase 4 (item 22): POST /api/agents/register + DELETE routes', () => {
  const testId = `dyn-route-${Date.now()}`;

  afterAll(() => { agentManager.unregister(testId); });

  it('registers a new agent via POST /register (immediately routable)', async () => {
    const res = await fetch(`${BASE}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: testId, name: 'Route Agent', domain: 'DOCUMENTATION', systemPrompt: 'You are a route-registered agent.' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { ok?: boolean; agent?: { id: string; runtime?: boolean }; issues?: string[] };
    expect(body.ok).toBe(true);
    expect(body.agent?.id).toBe(testId);
    expect(body.agent?.runtime).toBe(true);
    expect(agentManager.get(testId)).toBeDefined();
  });

  it('rejects an invalid definition with 400', async () => {
    const res = await fetch(`${BASE}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: 'Bad ID!', name: 'X', systemPrompt: 'short' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json() as { issues?: string[] };
    expect((body.issues ?? []).length).toBeGreaterThan(0);
  });

  it('rejects a duplicate id with 409', async () => {
    const res = await fetch(`${BASE}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: testId, name: 'Dup', domain: 'DOCUMENTATION', systemPrompt: 'You are a duplicate agent.' }),
    });
    expect(res.status).toBe(409);
  });

  it('DELETE /api/agents/:id unregisters the agent', async () => {
    const res = await fetch(`${BASE}/${testId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(agentManager.get(testId)).toBeUndefined();
  });

  it('DELETE returns 404 for an unregistered agent', async () => {
    const res = await fetch(`${BASE}/never-registered-id`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(404);
  });
});
