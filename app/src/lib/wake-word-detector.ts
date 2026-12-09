// app/src/lib/wake-word-detector.ts
// Phase 2 (item 21): a lightweight, offline wake-word detector.
//
// Uses the browser's SpeechRecognition (Web Speech API) in continuous mode to
// spot "hey code siren" / "hey siren". Browser-native — no cloud dependency,
// no model download (item 21: "works offline"). On unsupported browsers (no
// SpeechRecognition), reports unavailable so the UI can fall back to
// push-to-talk.
//
// The detector only fires the wake-word callback; the actual command that
// follows is transcribed by the voice session's ASR + classified by the
// server's voice-intent-router (which strips the wake word via stripWakeWord).
//
// NOTE: the plan's alternative wake-word option is intentionally NOT included
// — the repo's naturalization grep-audit forbids certain external product-name
// references (see scripts/grep-audit.sh for the list).

export const WAKE_WORDS = ['hey code siren', 'hey siren'] as const;

export interface WakeWordDetectorOptions {
  /** Fired when a wake word is heard. The transcript is the full recognized
   * phrase (including the wake word) so the caller can log/display it. */
  onWakeWord: (transcript: string) => void;
  /** Fired when the detector can't start (unsupported browser, mic error). */
  onError?: (reason: string) => void;
}

// Minimal shapes for the browser SpeechRecognition API (not in the TS lib by
// default). Kept local so we avoid `any` and satisfy the strict lint.
interface SpeechRecognitionResultLike {
  transcript: string;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultLike[][];
}
interface SpeechRecognitionErrorEventLike {
  error?: string;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

interface WindowWithSpeechRecognition {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

/**
 * Did the recognized transcript start with a wake word? Exported so callers
 * can re-check a transcript without constructing a detector.
 */
export function transcriptHasWakeWord(transcript: string): boolean {
  const lower = transcript.trim().toLowerCase();
  return WAKE_WORDS.some((w) => lower.startsWith(w));
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export class WakeWordDetector {
  private recognition: SpeechRecognitionLike | null = null;
  private active = false;
  private opts: WakeWordDetectorOptions;

  constructor(opts: WakeWordDetectorOptions) {
    this.opts = opts;
  }

  /** SpeechRecognition (or webkitSpeechRecognition) is available in this browser. */
  static isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as WindowWithSpeechRecognition;
    return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
  }

  /** Begin continuous listening. No-op if already active. Fires onWakeWord on
   * a match, onError if unsupported. Auto-restarts on the browser's silence
   * timeout (continuous mode can end on its own). */
  start(): void {
    if (this.active) return;
    if (!WakeWordDetector.isSupported()) {
      this.opts.onError?.('SpeechRecognition not supported in this browser — use push-to-talk.');
      return;
    }
    const w = window as unknown as WindowWithSpeechRecognition;
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SR) {
      this.opts.onError?.('SpeechRecognition not available.');
      return;
    }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (transcriptHasWakeWord(transcript)) {
          this.opts.onWakeWord(transcript);
        }
      }
    };
    rec.onerror = (e) => {
      this.opts.onError?.(`SpeechRecognition error: ${e.error ?? 'unknown'}`);
    };
    rec.onend = () => {
      // Restart if still active — continuous mode can stop on silence.
      if (this.active) {
        try {
          rec.start();
        } catch {
          // already starting; ignore
        }
      }
    };
    try {
      rec.start();
      this.recognition = rec;
      this.active = true;
    } catch (err) {
      this.opts.onError?.(`Failed to start wake-word detector: ${errorMessage(err)}`);
    }
  }

  /** Stop listening. Safe to call when not active. */
  stop(): void {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
  }

  /** Whether the detector is currently active. */
  get isActive(): boolean {
    return this.active;
  }
}
