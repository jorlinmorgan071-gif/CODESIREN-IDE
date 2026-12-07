// server/tests/unit/voice-intent-router-v2.test.ts
// Phase 2 (items 5 + 21): expanded intent router — 7 write/code intents +
// chat fallback, plus the wake-word helpers. Tests the parsing/validation/
// sanitization of the new intents (write-test, refactor, terminal, code) and
// the wake-word strip/contains helpers.
//
// parseIntentResponse() is pure, so the new-intent parsing tests call it
// directly with deterministic JSON — no ModelRouter mock needed. The
// wake-word helpers are also pure.

import { describe, it, expect } from 'vitest';
import {
  parseIntentResponse,
  stripWakeWord,
  containsWakeWord,
  WAKE_WORDS,
  CONFIDENCE_THRESHOLD,
} from '../../src/orchestration/voice-intent-router.js';

describe('Phase 2: wake-word helpers (item 21)', () => {
  it('WAKE_WORDS includes "hey code siren" and "hey siren"', () => {
    expect(WAKE_WORDS).toContain('hey code siren');
    expect(WAKE_WORDS).toContain('hey siren');
  });

  it('containsWakeWord matches a leading wake word (case-insensitive)', () => {
    expect(containsWakeWord('Hey Code Siren run the tests')).toBe(true);
    expect(containsWakeWord('hey siren, open the terminal')).toBe(true);
    expect(containsWakeWord('hey siren add a route')).toBe(true);
    expect(containsWakeWord('HEY CODE SIREN build the project')).toBe(true);
  });

  it('containsWakeWord is false for normal speech', () => {
    expect(containsWakeWord('run the tests')).toBe(false);
    expect(containsWakeWord('')).toBe(false);
    expect(containsWakeWord('hey can you help')).toBe(false);
  });

  it('stripWakeWord removes the leading wake word + optional punctuation', () => {
    expect(stripWakeWord('Hey Code Siren run the tests')).toBe('run the tests');
    expect(stripWakeWord('hey siren, open the terminal')).toBe('open the terminal');
    expect(stripWakeWord('hey siren add a route')).toBe('add a route');
    expect(stripWakeWord('Hey Code Siren! run the tests')).toBe('run the tests');
  });

  it('stripWakeWord leaves non-wake-word transcripts unchanged', () => {
    expect(stripWakeWord('run the tests')).toBe('run the tests');
    expect(stripWakeWord('')).toBe('');
  });
});

describe('Phase 2: expanded intents — parsing + validation (parseIntentResponse)', () => {
  it('write-test: parses + sanitizes targetFile', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'write-test', confidence: 0.9,
      params: { targetFile: 'foo.ts', description: 'unit tests for foo' },
    }));
    expect(r.type).toBe('write-test');
    expect(r.confidence).toBeGreaterThanOrEqual(CONFIDENCE_THRESHOLD);
    expect((r.params as any).targetFile).toBe('foo.ts');
    expect((r.params as any).description).toBe('unit tests for foo');
  });

  it('write-test: rejects path traversal in targetFile (fail-safe to chat)', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'write-test', confidence: 0.9,
      params: { targetFile: '../../../etc/passwd', description: 'x' },
    }));
    expect(r.type).toBe('chat');
  });

  it('write-test: rejects absolute paths (fail-safe to chat)', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'write-test', confidence: 0.9,
      params: { targetFile: '/etc/passwd', description: 'x' },
    }));
    expect(r.type).toBe('chat');
  });

  it('write-test: missing description -> chat', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'write-test', confidence: 0.9,
      params: { targetFile: 'foo.ts' },
    }));
    expect(r.type).toBe('chat');
  });

  it('refactor: parses targetFile + description', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'refactor', confidence: 0.88,
      params: { targetFile: 'src/auth/login.ts', description: 'use async/await' },
    }));
    expect(r.type).toBe('refactor');
    expect((r.params as any).targetFile).toBe('src/auth/login.ts');
    expect((r.params as any).description).toBe('use async/await');
  });

  it('terminal: parses command + description', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'terminal', confidence: 0.9,
      params: { command: 'npm test', description: 'run the tests' },
    }));
    expect(r.type).toBe('terminal');
    expect((r.params as any).command).toBe('npm test');
    expect((r.params as any).description).toBe('run the tests');
  });

  it('terminal: empty command is allowed ("open the terminal")', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'terminal', confidence: 0.9,
      params: { command: '', description: 'open terminal' },
    }));
    expect(r.type).toBe('terminal');
    expect((r.params as any).command).toBe('');
  });

  it('terminal: missing command -> chat', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'terminal', confidence: 0.9,
      params: { description: 'open terminal' },
    }));
    expect(r.type).toBe('chat');
  });

  it('code: parses free-form code request + optional language', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'code', confidence: 0.85,
      params: { description: 'write a bcrypt password hasher', language: 'typescript' },
    }));
    expect(r.type).toBe('code');
    expect((r.params as any).description).toContain('bcrypt');
    expect((r.params as any).language).toBe('typescript');
  });

  it('code: language is optional', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'code', confidence: 0.85,
      params: { description: 'generate an email regex' },
    }));
    expect(r.type).toBe('code');
    expect((r.params as any).language).toBeUndefined();
  });

  it('below-threshold confidence forces chat', () => {
    const r = parseIntentResponse(JSON.stringify({
      type: 'write-test', confidence: 0.5,
      params: { targetFile: 'foo.ts', description: 'x' },
    }));
    expect(r.type).toBe('chat');
  });

  it('invalid type defaults to chat', () => {
    const r = parseIntentResponse(JSON.stringify({ type: 'write-bogus', confidence: 0.99 }));
    expect(r.type).toBe('chat');
  });

  it('unparseable response defaults to chat (fail-safe)', () => {
    const r = parseIntentResponse('not json at all');
    expect(r.type).toBe('chat');
    expect(r.confidence).toBe(0);
  });

  it('strips a markdown code fence before parsing', () => {
    const r = parseIntentResponse('```json\n{"type":"terminal","confidence":0.9,"params":{"command":"npm test"}}\n```');
    expect(r.type).toBe('terminal');
    expect((r.params as any).command).toBe('npm test');
  });

  it('retains the original three write intents (no regression)', () => {
    expect(parseIntentResponse(JSON.stringify({
      type: 'write-route', confidence: 0.95,
      params: { routeName: 'login', description: 'POST /api/login' },
    })).type).toBe('write-route');
    expect(parseIntentResponse(JSON.stringify({
      type: 'write-migration', confidence: 0.92,
      params: { description: 'users table' },
    })).type).toBe('write-migration');
    expect(parseIntentResponse(JSON.stringify({
      type: 'write-component', confidence: 0.9,
      params: { componentName: 'UserCard', description: 'a card' },
    })).type).toBe('write-component');
  });
});
