import { describe, it, expect } from 'vitest';
import { parseAction } from '../../src/orchestration/strategies/react.js';

const input = (text: string) => JSON.parse(parseAction(text)![1]);

describe('parseAction — multi-line Action Input', () => {
  it('reads pretty-printed JSON', () => {
    expect(input('Action: write\nAction Input: {\n  "path": "a.ts",\n  "content": "x"\n}')).toEqual({ path: 'a.ts', content: 'x' });
  });
  it('reads a fenced JSON block', () => {
    expect(input('Action: write\nAction Input:\n```json\n{"path": "a.ts"}\n```')).toEqual({ path: 'a.ts' });
  });
  it('ignores braces inside strings and text after the object', () => {
    expect(input('Action: w\nAction Input: {"c": "if (a) { \\"}\\" }"}\nObservation: made up {x}')).toEqual({ c: 'if (a) { "}" }' });
  });
  it('keeps the single-line and missing-input behaviour', () => {
    expect(input('Action: t\nAction Input: {"a":1}')).toEqual({ a: 1 });
    expect(input('Action: t')).toEqual({});
  });
});
