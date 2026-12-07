// server/tests/unit/voice-prosody.test.ts
// Phase 2 (item 20 — Natural Voice): SSML + prosody layer. Tests the pure
// prosodyForAgentState() mapping (agent state -> pitch/rate/emotion) + the
// toSSML() wrapper (SSML <prosody> generation + XML escaping). The provider
// application of prosody is a follow-up chunk; this covers the testable core.
import { describe, it, expect } from 'vitest';
import {
  prosodyForAgentState,
  toSSML,
} from '../../src/orchestrator/voice-settings.js';

describe('Phase 2 (item 20): prosodyForAgentState — agent state -> prosody', () => {
  it('thinking -> lower pitch + slower rate (measured, deliberate)', () => {
    const p = prosodyForAgentState('thinking');
    expect(p.pitch).toBeLessThan(0);
    expect(p.rate).toBeLessThan(1.0);
    expect(p.emotion).toBe('thinking');
  });

  it('happy -> higher pitch + faster rate (bright, energetic)', () => {
    const p = prosodyForAgentState('happy');
    expect(p.pitch).toBeGreaterThan(0);
    expect(p.rate).toBeGreaterThan(1.0);
    expect(p.emotion).toBe('happy');
  });

  it('success -> slightly higher pitch + slightly faster rate', () => {
    const p = prosodyForAgentState('success');
    expect(p.pitch).toBeGreaterThan(0);
    expect(p.rate).toBeGreaterThan(1.0);
    expect(p.emotion).toBe('happy');
  });

  it('error -> lower pitch + slower rate (subdued, careful)', () => {
    const p = prosodyForAgentState('error');
    expect(p.pitch).toBeLessThan(0);
    expect(p.rate).toBeLessThan(1.0);
    expect(p.emotion).toBe('sad');
  });

  it('neutral -> default (0 pitch, 1.0 rate, neutral emotion)', () => {
    const p = prosodyForAgentState('neutral');
    expect(p.pitch).toBe(0);
    expect(p.rate).toBe(1.0);
    expect(p.emotion).toBe('neutral');
  });
});

describe('Phase 2 (item 20): toSSML — SSML <prosody> generation', () => {
  it('wraps text in <speak><prosody> with pitch + rate attributes', () => {
    const ssml = toSSML('run the tests', prosodyForAgentState('thinking'));
    expect(ssml).toContain('<speak>');
    expect(ssml).toContain('</speak>');
    expect(ssml).toContain('<prosody');
    expect(ssml).toContain('pitch=');
    expect(ssml).toContain('rate=');
    expect(ssml).toContain('run the tests');
  });

  it('neutral prosody -> pitch="medium" rate="medium"', () => {
    const ssml = toSSML('hello', prosodyForAgentState('neutral'));
    expect(ssml).toContain('pitch="medium"');
    expect(ssml).toContain('rate="medium"');
  });

  it('positive pitch renders as +Nst semitones', () => {
    const ssml = toSSML('hi', { pitch: 1.5, rate: 1.0, emotion: 'happy' });
    expect(ssml).toContain('pitch="+1.5st"');
  });

  it('negative pitch renders as -Nst semitones', () => {
    const ssml = toSSML('hi', { pitch: -2, rate: 1.0, emotion: 'sad' });
    expect(ssml).toContain('pitch="-2st"');
  });

  it('non-neutral rate renders as a percentage', () => {
    const ssml = toSSML('hi', { pitch: 0, rate: 0.85, emotion: 'thinking' });
    expect(ssml).toContain('rate="85%"');
  });

  it('rate 1.1 -> "110%"', () => {
    const ssml = toSSML('hi', { pitch: 0, rate: 1.1, emotion: 'happy' });
    expect(ssml).toContain('rate="110%"');
  });

  it('escapes XML-special characters in the text body', () => {
    const ssml = toSSML('a < b & c > d "e"', prosodyForAgentState('neutral'));
    expect(ssml).toContain('&lt;');
    expect(ssml).toContain('&amp;');
    expect(ssml).toContain('&gt;');
    expect(ssml).toContain('&quot;');
    // the raw chars must not appear inside the text portion (only as SSML tags)
    expect(ssml).not.toMatch(/a < b/);
  });
});
