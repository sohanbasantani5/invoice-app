/** Deepgram first, the browser's own recognition if it can't be used. */
import { DeepgramProvider } from "./deepgram-provider";
import { WebSpeechProvider, type SpeechProvider, type SpeechState, type VoiceLanguage } from "./speech-provider";

type Primary = SpeechProvider & { onFail: (reason: string) => void };

export class FallbackSpeechProvider implements SpeechProvider {
  private useBackup = false;
  private notice: (m: string) => void = () => {};
  private error: (m: string) => void = () => {};
  private state: (s: SpeechState) => void = () => {};

  constructor(private readonly primary: Primary, private readonly backup: SpeechProvider) {
    primary.onFail = (reason) => {
      // A refused microphone is refused for both engines.
      if (reason === "NotAllowedError") {
        this.error("Microphone permission denied");
        this.state("idle");
        return;
      }
      this.useBackup = true;
      if (!backup.isSupported()) {
        this.error("Voice is unavailable right now");
        this.state("idle");
        return;
      }
      this.notice("Using browser speech");
      backup.start();
    };
  }

  private get current() {
    return this.useBackup ? this.backup : this.primary;
  }
  isSupported() {
    return this.primary.isSupported() || this.backup.isSupported();
  }
  /** A short note when the engine changes. */
  onNotice(cb: (m: string) => void) {
    this.notice = cb;
  }
  onInterim(cb: (t: string) => void) {
    this.primary.onInterim(cb);
    this.backup.onInterim(cb);
  }
  onFinal(cb: (t: string) => void) {
    this.primary.onFinal(cb);
    this.backup.onFinal(cb);
  }
  onError(cb: (m: string) => void) {
    this.error = cb;
    this.backup.onError(cb);
  }
  onStateChange(cb: (s: SpeechState) => void) {
    this.state = cb;
    this.primary.onStateChange(cb);
    this.backup.onStateChange(cb);
  }
  setLanguage(lang: VoiceLanguage) {
    this.primary.setLanguage(lang);
    this.backup.setLanguage(lang);
  }
  start() {
    // Each new session tries Deepgram again, unless the browser is offline.
    this.useBackup = !this.primary.isSupported() || (typeof navigator !== "undefined" && navigator.onLine === false);
    this.current.start();
  }
  stop() {
    this.current.stop();
  }
  pause() {
    this.current.pause();
  }
  resume() {
    this.current.resume();
  }
}

/** The single place to choose the speech engine. */
export function createSpeechProvider(keyterms?: () => string[]): FallbackSpeechProvider {
  return new FallbackSpeechProvider(new DeepgramProvider(keyterms), new WebSpeechProvider());
}
