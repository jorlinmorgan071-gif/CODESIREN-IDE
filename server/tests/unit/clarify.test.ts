// server/tests/unit/clarify.test.ts
// Phase 3 (item 13): gap-detection + structured clarifying questions.
// Tests detectGaps (the default check + custom detectors) + buildClarifyingQuestion,
// including the exit-gate scenario: "build a site" with no spec -> a gap.
import { describe, it, expect } from 'vitest';
import { detectGaps, buildClarifyingQuestion, type RequiredInput } from '../../src/orchestrator/clarify.js';

describe('Phase 3 (item 13): detectGaps', () => {
  const inputs: RequiredInput[] = [
    { field: 'buildSpec', label: 'spec', question: 'What would you like me to build? Add the key features.' },
  ];

  it('exit gate: detects a gap for "build a site" with no spec in context', () => {
    const gaps = detectGaps('build a site', {}, inputs);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].field).toBe('buildSpec');
    expect(gaps[0].question).toContain('build');
  });

  it('no gap when the description mentions the label', () => {
    const gaps = detectGaps('build a site — the spec is a dark theme', {}, inputs);
    expect(gaps).toHaveLength(0); // 'spec' is in the description
  });

  it('no gap when the input is present in the context', () => {
    const gaps = detectGaps('build a site', { buildSpec: 'dark theme, 3 pages' }, inputs);
    expect(gaps).toHaveLength(0);
  });

  it('no gap when the agent declares no required inputs', () => {
    expect(detectGaps('build a site', {}, undefined)).toEqual([]);
    expect(detectGaps('build a site', {}, [])).toEqual([]);
  });

  it('uses a custom detector when provided (vague-short detection)', () => {
    const vagueInputs: RequiredInput[] = [
      { field: 'details', label: 'details', question: 'Add more details.', detect: (desc) => desc.trim().length >= 20 },
    ];
    // "build a site" is 12 chars -> below threshold -> gap
    expect(detectGaps('build a site', {}, vagueInputs)).toHaveLength(1);
    // "create a login route with JWT auth" is 33 chars -> above threshold -> no gap
    expect(detectGaps('create a login route with JWT auth', {}, vagueInputs)).toHaveLength(0);
  });

  it('detects multiple gaps (each missing input becomes a gap)', () => {
    const multi: RequiredInput[] = [
      { field: 'targetFile', label: 'target file', question: 'Which file?' },
      { field: 'testFramework', label: 'test framework', question: 'Which framework?' },
    ];
    const gaps = detectGaps('add tests', {}, multi);
    expect(gaps).toHaveLength(2);
    expect(gaps.map((g) => g.field)).toEqual(['targetFile', 'testFramework']);
  });
});

describe('Phase 3 (item 13): buildClarifyingQuestion', () => {
  it('returns the single question for one gap', () => {
    const q = buildClarifyingQuestion([{ field: 'spec', label: 'spec', question: 'What features?' }]);
    expect(q).toBe('What features?');
  });

  it('composes a numbered list for multiple gaps', () => {
    const q = buildClarifyingQuestion([
      { field: 'a', label: 'a', question: 'What A?' },
      { field: 'b', label: 'b', question: 'What B?' },
    ]);
    expect(q).toContain('1. What A?');
    expect(q).toContain('2. What B?');
  });

  it('returns an empty string when there are no gaps', () => {
    expect(buildClarifyingQuestion([])).toBe('');
  });
});
