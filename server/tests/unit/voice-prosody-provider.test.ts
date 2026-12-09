// server/tests/unit/voice-prosody-provider.test.ts
// Phase 2 (item 20 follow-up): provider prosody wiring. Tests the
// prosodyToElevenLabsVoiceSettings mapper (emotion -> voice_settings) that the
// ElevenLabs provider applies when prosody is passed.
import { describe, it, expect } from 'vitest';
import {
  prosodyToElevenLabsVoiceSettings,
  prosodyForAgentState,
} from '../../src/orchestrator/voice-settings.js';

describe('Phase 2 (item 20): prosodyToElevenLabsVoiceSettings', () => {
  it('happy -> low stability (expressive) + high style (exaggerated)', () => {
    const vs = prosodyToElevenLabsVoiceSettings(prosodyForAgentState('happy'));
    expect(vs.stability).toBeLessThan(0.5);
    expect(vs.style).toBeGreaterThan(0.4);
    expect(vs.use_speaker_boost).toBe(true);
  });

  it('sad (error state) -> high stability (subdued)', () => {
    const vs = prosodyToElevenLabsVoiceSettings(prosodyForAgentState('error')); // error -> sad
    expect(vs.stability).toBeGreaterThan(0.5);
    expect(vs.use_speaker_boost).toBe(false);
  });

  it('thinking -> moderate-high stability + low style (measured)', () => {
    const vs = prosodyToElevenLabsVoiceSettings(prosodyForAgentState('thinking'));
    expect(vs.stability).toBeGreaterThan(0.5);
    expect(vs.style).toBeLessThan(0.4);
  });

  it('neutral -> mid stability + zero style', () => {
    const vs = prosodyToElevenLabsVoiceSettings(prosodyForAgentState('neutral'));
    expect(vs.stability).toBe(0.5);
    expect(vs.style).toBe(0);
  });

  it('every emotion produces values in the valid ElevenLabs range (0..1)', () => {
    const states = ['neutral', 'thinking', 'happy', 'error', 'success'] as const;
    for (const s of states) {
      const vs = prosodyToElevenLabsVoiceSettings(prosodyForAgentState(s));
      expect(vs.stability).toBeGreaterThanOrEqual(0);
      expect(vs.stability).toBeLessThanOrEqual(1);
      expect(vs.similarity_boost).toBeGreaterThanOrEqual(0);
      expect(vs.similarity_boost).toBeLessThanOrEqual(1);
      expect(vs.style).toBeGreaterThanOrEqual(0);
      expect(vs.style).toBeLessThanOrEqual(1);
    }
  });

  it('similarity_boost is held constant (0.75) so the voice stays recognizable', () => {
    const states = ['neutral', 'thinking', 'happy', 'error', 'success'] as const;
    const values = new Set(states.map((s) => prosodyToElevenLabsVoiceSettings(prosodyForAgentState(s)).similarity_boost));
    expect(values.size).toBe(1);
    expect(values.has(0.75)).toBe(true);
  });
});
