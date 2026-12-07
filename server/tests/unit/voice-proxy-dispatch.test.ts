// server/tests/unit/voice-proxy-dispatch.test.ts
// Phase 2 (items 5 + 21): voice-proxy dispatch — tests the pure buildCodePrompt
// helper that constructs the Architect Agent prompt for the free-form code
// intents (write-test / refactor / code). The full dispatch (proposed-action
// builders + confirmWrite execution branches) is integration-level (needs the
// AgentManager); buildCodePrompt is the unit-testable core.
import { describe, it, expect } from 'vitest';
import { buildCodePrompt } from '../../src/systems/voice/voice-proxy.js';
import type { WriteTestParams, RefactorParams, CodeParams } from '../../src/orchestration/voice-intent-router.js';

describe('Phase 2: voice-proxy buildCodePrompt (item 5)', () => {
  it('write-test: names the source file + a .test.ts sibling', () => {
    const p: WriteTestParams = { targetFile: 'foo.ts', description: 'unit tests for foo' };
    const prompt = buildCodePrompt('write-test', p);
    expect(prompt).toContain('foo.ts');
    expect(prompt).toContain('foo.test.ts');
    expect(prompt).toContain('unit tests for foo');
  });

  it('write-test: .tsx maps to .test.tsx', () => {
    const p: WriteTestParams = { targetFile: 'src/Button.tsx', description: 'render tests' };
    const prompt = buildCodePrompt('write-test', p);
    expect(prompt).toContain('Button.test.tsx');
  });

  it('refactor: names the file + the description + "modify the existing file"', () => {
    const p: RefactorParams = { targetFile: 'src/auth/login.ts', description: 'use async/await' };
    const prompt = buildCodePrompt('refactor', p);
    expect(prompt).toContain('src/auth/login.ts');
    expect(prompt).toContain('use async/await');
    expect(prompt).toContain('modify the existing file');
  });

  it('code: includes the description', () => {
    const p: CodeParams = { description: 'write a bcrypt password hasher' };
    const prompt = buildCodePrompt('code', p);
    expect(prompt).toContain('bcrypt password hasher');
    expect(prompt).toContain('Write code');
  });

  it('code: includes the language when provided', () => {
    const p: CodeParams = { description: 'hash passwords', language: 'typescript' };
    const prompt = buildCodePrompt('code', p);
    expect(prompt).toContain('in typescript');
  });

  it('code: omits the language note when not provided', () => {
    const p: CodeParams = { description: 'hash passwords' };
    const prompt = buildCodePrompt('code', p);
    // "Write code: hash passwords" — no "in <lang>" suffix
    expect(prompt).toBe('Write code: hash passwords');
  });
});
