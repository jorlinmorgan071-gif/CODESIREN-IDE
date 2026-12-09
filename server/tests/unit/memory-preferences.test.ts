// server/tests/unit/memory-preferences.test.ts
// Phase 3 (item 9) exit gate: "A preference stated in session 1 is recalled
// in session 2." Preferences are scoped to (userId, projectId) — session-
// independent — so they survive a session change. This test stores a
// preference under one session and recalls it under a different session with
// the same user + project.
import { describe, it, expect } from 'vitest';
import { memoryEngine } from '../../src/memory/engine.js';
import type { SessionScope } from '../../src/tenancy/scope.js';

const USER = `prefs-owner-${Date.now()}`;
const PROJECT = `prefs-project-${Date.now()}`;

// Two sessions for the SAME user + project (different sessionIds).
const session1: SessionScope = { userId: USER, projectId: PROJECT, sessionId: crypto.randomUUID() };
const session2: SessionScope = { userId: USER, projectId: PROJECT, sessionId: crypto.randomUUID() };

describe('Phase 3 (item 9): preferences layer — cross-session recall', () => {
  it('stores a preference in session 1', async () => {
    const result = await memoryEngine.storePreference(session1, 'coding-style', 'tabs over spaces');
    expect(result.key).toBe('coding-style');
    expect(result.value).toBe('tabs over spaces');
  });

  it('recalls the preference in session 2 (the exit gate)', async () => {
    const prefs = await memoryEngine.recallPreferences(session2);
    expect(prefs.length).toBeGreaterThanOrEqual(1);
    const codingStyle = prefs.find((p) => p.key === 'coding-style');
    expect(codingStyle).toBeDefined();
    expect(codingStyle?.value).toBe('tabs over spaces');
  });

  it('upserts an existing preference (restating a key overwrites)', async () => {
    await memoryEngine.storePreference(session1, 'coding-style', 'spaces, 2-wide');
    const prefs = await memoryEngine.recallPreferences(session2);
    const codingStyle = prefs.find((p) => p.key === 'coding-style');
    expect(codingStyle?.value).toBe('spaces, 2-wide');
  });

  it('stores multiple distinct preferences', async () => {
    await memoryEngine.storePreference(session1, 'voice', 'elevenlabs');
    await memoryEngine.storePreference(session1, 'framework', 'react');
    const prefs = await memoryEngine.recallPreferences(session2);
    const keys = prefs.map((p) => p.key);
    expect(keys).toContain('coding-style');
    expect(keys).toContain('voice');
    expect(keys).toContain('framework');
  });

  it('isolates preferences per user (a different user sees none of this user\'s prefs)', async () => {
    const otherUser: SessionScope = {
      userId: `prefs-other-${Date.now()}`,
      projectId: PROJECT,
      sessionId: crypto.randomUUID(),
    };
    const otherPrefs = await memoryEngine.recallPreferences(otherUser);
    expect(otherPrefs.find((p) => p.key === 'coding-style')).toBeUndefined();
    expect(otherPrefs.find((p) => p.key === 'voice')).toBeUndefined();
  });

  it('deletes a preference (and the deletion is visible from session 2)', async () => {
    const deleted = await memoryEngine.deletePreference(session1, 'framework');
    expect(deleted).toBe(true);
    const prefs = await memoryEngine.recallPreferences(session2);
    expect(prefs.find((p) => p.key === 'framework')).toBeUndefined();
  });

  it('deletePreference returns false for a key that was never stored', async () => {
    const deleted = await memoryEngine.deletePreference(session1, 'never-stored');
    expect(deleted).toBe(false);
  });

  it('storePreference rejects an empty key or value', async () => {
    await expect(memoryEngine.storePreference(session1, '', 'value')).rejects.toThrow();
    await expect(memoryEngine.storePreference(session1, 'key', '')).rejects.toThrow();
  });
});
