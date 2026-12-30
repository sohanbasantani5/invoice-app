/**
 * Speech-to-text provider boundary. Phase 1 uses the browser's Web Speech API; a Deepgram or Groq
 * provider can implement the same interface and be returned from createSpeechProvider().
 */

export type VoiceLanguage = "en-IN" | "hi-IN";
export type SpeechState = "idle" | "listening" | "paused";

export interface SpeechProvider {
  start(): void;
  stop(): void;
  /** Mute: stop recognising but stay active (state "paused"). */
  pause(): void;
  /** Un-mute after pause(). */
  resume(): void;
  setLanguage(lang: VoiceLanguage): void;
  isSupported(): boolean;
  onInterim(cb: (text: string) => void): void;
  onFinal(cb: (text: string) => void): void;
  onError(cb: (message: string) => void): void;
  onStateChange(cb: (state: SpeechState) => void): void;
}

export const UNSUPPORTED_MESSAGE = "Voice works in Chrome or Edge";

// The Web Speech types are not in TypeScript's DOM lib, so describe the parts used here.
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  0: RecognitionAlternative;
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface RecognitionErrorEvent {
  error: string;
}
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
export type RecognitionCtor = new () => RecognitionLike;

function browserCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noop = () => {};

export class WebSpeechProvider implements SpeechProvider {
  private rec: RecognitionLike | null = null;
  private lang: VoiceLanguage = "en-IN";
  private wanted = false;
  private paused = false;
  private interim: (t: string) => void = noop;
  private final: (t: string) => void = noop;
  private error: (m: string) => void = noop;
  private state: (s: SpeechState) => void = noop;

  /** `ctor` is injectable so tests can pass a fake recognizer. */
  constructor(private readonly ctor: RecognitionCtor | null = browserCtor()) {}

  isSupported() {
    return this.ctor != null;
  }
  onInterim(cb: (t: string) => void) {
    this.interim = cb;
  }
  onFinal(cb: (t: string) => void) {
    this.final = cb;
  }
  onError(cb: (m: string) => void) {
    this.error = cb;
  }
  onStateChange(cb: (s: SpeechState) => void) {
    this.state = cb;
  }

  setLanguage(lang: VoiceLanguage) {
    this.lang = lang;
    if (this.wanted && !this.paused) {
      // The language is fixed per recognition session, so restart it (onend re-opens it).
      this.rec?.stop();
    }
  }

  start() {
    if (!this.ctor) {
      this.error(UNSUPPORTED_MESSAGE);
      return;
    }
    if (this.wanted) return;
    this.wanted = true;
    this.open();
  }

  pause() {
    if (!this.wanted || this.paused) return;
    this.paused = true;
    this.detach();
    this.state("paused");
  }

  resume() {
    if (!this.wanted || !this.paused) return;
    this.paused = false;
    this.open();
  }

  private detach() {
    const rec = this.rec;
    this.rec = null;
    if (rec) {
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    }
  }

  stop() {
    this.paused = false;
    this.wanted = false;
    const rec = this.rec;
    this.rec = null;
    if (rec) {
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    }
    this.state("idle");
  }

  private open() {
    if (!this.ctor) return;
    const rec = new this.ctor();
    rec.lang = this.lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript;
        if (r.isFinal) {
          const t = text.trim();
          if (t) this.final(t);
        } else interim += text;
      }
      if (interim.trim()) this.interim(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.wanted = false;
        this.error("Microphone permission denied");
        this.state("idle");
        return;
      }
      this.error(e.error);
    };
    rec.onend = () => {
      // Chrome ends sessions after a pause; keep going while the user still wants to listen.
      if (this.wanted && this.rec === rec) this.open();
    };
    this.rec = rec;
    try {
      rec.start();
      this.state("listening");
    } catch (err) {
      this.wanted = false;
      this.error(err instanceof Error ? err.message : "Could not start");
      this.state("idle");
    }
  }
}

/** The single place to swap the speech engine (Phase 2: Deepgram / Groq). */
export function createSpeechProvider(): SpeechProvider {
  return new WebSpeechProvider();
}
