// server/tests/unit/voice-transcript-edit.test.ts
// Phase 2 (item 5): transcript edit-before-run — tests the pure
// withEditedDescription helper that applies the user's edited description to
// the intent params before execution.
import { describe, it, expect } from 'vitest';
import { withEditedDescription } from '../../src/systems/voice/voice-proxy.js';
import type {
  WriteTestParams,
  RefactorParams,
  CodeParams,
  TerminalParams,
  WriteRouteParams,
} from '../../src/orchestration/voice-intent-router.js';

describe('Phase 2 (item 5): withEditedDescription', () => {
  it('overrides the description when a non-empty edit is provided', () => {
    const p: WriteTestParams = { targetFile: 'foo.ts', description: 'unit tests for foo' };
    const edited = withEditedDescription(p, 'better tests for foo');
    expect(edited.description).toBe('better tests for foo');
    expect(edited.targetFile).toBe('foo.ts'); // other fields unchanged
  });

  it('preserves other fields (refactor targetFile)', () => {
    const p: RefactorParams = { targetFile: 'src/auth/login.ts', description: 'use async/await' };
    const edited = withEditedDescription(p, 'use async/await + error handling');
    expect(edited.description).toBe('use async/await + error handling');
    expect(edited.targetFile).toBe('src/auth/login.ts');
  });

  it('overrides for the code intent (language preserved)', () => {
    const p: CodeParams = { description: 'hash passwords', language: 'typescript' };
    const edited = withEditedDescription(p, 'hash passwords with bcrypt');
    expect(edited.description).toBe('hash passwords with bcrypt');
    expect(edited.language).toBe('typescript');
  });

  it('does NOT override when editedDescription is undefined', () => {
    const p: WriteRouteParams = { routeName: 'login', description: 'POST /api/login' };
    const edited = withEditedDescription(p, undefined);
    expect(edited.description).toBe('POST /api/login'); // unchanged
  });

  it('does NOT override when editedDescription is empty (would break the agent prompt)', () => {
    const p: WriteTestParams = { targetFile: 'foo.ts', description: 'unit tests' };
    const edited = withEditedDescription(p, '');
    expect(edited.description).toBe('unit tests'); // unchanged — empty is not a meaningful edit
  });

  it('does NOT override terminal (command, no description)', () => {
    const p: TerminalParams = { command: 'npm test' }; // no description field set
    const edited = withEditedDescription(p, 'edited description');
    expect((edited as TerminalParams).command).toBe('npm test'); // unchanged
    expect((edited as TerminalParams).description).toBeUndefined();
  });

  it('returns the same object reference when no edit is applied', () => {
    const p: WriteTestParams = { targetFile: 'foo.ts', description: 'unit tests' };
    const edited = withEditedDescription(p, undefined);
    expect(edited).toBe(p); // no copy when no edit
  });
});
