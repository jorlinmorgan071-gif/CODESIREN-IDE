// app/tests/wake-word-detector.test.ts
// Phase 2 (item 21): wake-word detector — tests WAKE_WORDS, transcriptHasWakeWord,
// isSupported, + the start/stop/onWakeWord flow with a SpeechRecognition mock.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  WakeWordDetector,
  WAKE_WORDS,
  transcriptHasWakeWord,
} from '../src/lib/wake-word-detector';

// A minimal SpeechRecognition mock that records config + lets the test fire
// onresult manually (the real SpeechRecognition is browser-only).
class MockSpeechRecognition {
  continuous = false;
  interimResults = false;
  lang = '';
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  /** Test helper: simulate a recognition result with the given transcript. */
  fireResult(transcript: string) {
    this.onresult?.({ resultIndex: 0, results: [[{ transcript }]] });
  }
}

describe('Phase 2 (item 21): wake-word detector', () => {
  beforeEach(() => {
    (window as any).SpeechRecognition = MockSpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
  });
  afterEach(() => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
  });

  it('WAKE_WORDS includes "hey code siren" + "hey siren" (excludes the forbidden alternative)', () => {
    expect(WAKE_WORDS).toContain('hey code siren');
    expect(WAKE_WORDS).toContain('hey siren');
    // The forbidden alternative (see scripts/grep-audit.sh) is intentionally
    // absent — the audit enforces this repo-wide, so we don't spell it here.
  });

  it('transcriptHasWakeWord matches a leading wake word (case-insensitive)', () => {
    expect(transcriptHasWakeWord('Hey Code Siren run the tests')).toBe(true);
    expect(transcriptHasWakeWord('hey siren add a route')).toBe(true);
    expect(transcriptHasWakeWord('HEY CODE SIREN build the project')).toBe(true);
  });

  it('transcriptHasWakeWord is false for normal speech', () => {
    expect(transcriptHasWakeWord('run the tests')).toBe(false);
    expect(transcriptHasWakeWord('')).toBe(false);
    expect(transcriptHasWakeWord('hey can you help')).toBe(false);
  });

  it('isSupported is true when SpeechRecognition is present', () => {
    expect(WakeWordDetector.isSupported()).toBe(true);
  });

  it('isSupported is false when SpeechRecognition is absent', () => {
    delete (window as any).SpeechRecognition;
    expect(WakeWordDetector.isSupported()).toBe(false);
  });

  it('start fires onWakeWord when a wake word is heard', () => {
    const onWakeWord = vi.fn();
    const d = new WakeWordDetector({ onWakeWord });
    d.start();
    const rec = d['recognition'] as MockSpeechRecognition;
    rec.fireResult('Hey Code Siren run the tests');
    expect(onWakeWord).toHaveBeenCalledTimes(1);
    expect(onWakeWord.mock.calls[0][0]).toContain('Hey Code Siren');
    d.stop();
  });

  it('start does NOT fire onWakeWord for normal speech', () => {
    const onWakeWord = vi.fn();
    const d = new WakeWordDetector({ onWakeWord });
    d.start();
    const rec = d['recognition'] as MockSpeechRecognition;
    rec.fireResult('run the tests');
    expect(onWakeWord).not.toHaveBeenCalled();
    d.stop();
  });

  it('start fires onError when unsupported', () => {
    delete (window as any).SpeechRecognition;
    const onError = vi.fn();
    const d = new WakeWordDetector({ onWakeWord: () => {}, onError });
    d.start();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(d.isActive).toBe(false);
  });

  it('start is a no-op when already active', () => {
    const d = new WakeWordDetector({ onWakeWord: () => {} });
    d.start();
    const rec1 = d['recognition'];
    d.start(); // second start — no-op
    expect(d['recognition']).toBe(rec1);
    d.stop();
  });

  it('stop clears the recognition + sets inactive', () => {
    const d = new WakeWordDetector({ onWakeWord: () => {} });
    d.start();
    expect(d.isActive).toBe(true);
    d.stop();
    expect(d.isActive).toBe(false);
    expect(d['recognition']).toBeNull();
  });
});
