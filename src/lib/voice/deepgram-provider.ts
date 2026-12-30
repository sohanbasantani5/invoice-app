/**
 * Deepgram Nova-3 through our server: this account's key can't mint browser tokens, so short utterances
 * are sent to /api/voice/transcribe. The microphone is open only between start() and stop().
 */
import type { SpeechProvider, SpeechState, VoiceLanguage } from "./speech-provider";
import { encodeWav, Segmenter } from "./utterance";

const ENDPOINT = "/api/voice/transcribe";
const noop = () => {};

export class DeepgramProvider implements SpeechProvider {
  private lang: VoiceLanguage = "en-IN";
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private segmenter: Segmenter | null = null;
  private session = 0;
  private active = false;
  private paused = false;
  private sending: Promise<void> = Promise.resolve();
  private interim: (t: string) => void = noop;
  private final: (t: string) => void = noop;
  private state: (s: SpeechState) => void = noop;
  /** Deepgram can't be used; the caller should switch engines. */
  onFail: (reason: string) => void = noop;

  constructor(private readonly keyterms: () => string[] = () => []) {}

  isSupported() {
    return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && "AudioContext" in window;
  }
  onInterim(cb: (t: string) => void) {
    this.interim = cb;
  }
  onFinal(cb: (t: string) => void) {
    this.final = cb;
  }
  onError() {}
  onStateChange(cb: (s: SpeechState) => void) {
    this.state = cb;
  }
  setLanguage(lang: VoiceLanguage) {
    this.lang = lang;
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.paused = false;
    const session = ++this.session;
    // Created inside the click so iPhone Safari lets it run.
    const context = new AudioContext();
    this.context = context;
    this.state("listening");
    void this.open(context, session);
  }

  private async open(context: AudioContext, session: number) {
    try {
      // Check the service before asking for the mic, so an unconfigured server never opens it.
      const res = await fetch(ENDPOINT, { signal: AbortSignal.timeout(4000) });
      const check = res.ok ? ((await res.json()) as { available?: boolean }) : {};
      if (session !== this.session) return;
      if (!check.available) return this.fail("not configured");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      if (session !== this.session) return stream.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      // Mute may have been pressed while the permission prompt was open.
      stream.getAudioTracks().forEach((t) => (t.enabled = !this.paused));
      await context.resume();
      if (session !== this.session) return;
      this.segmenter = new Segmenter(context.sampleRate, (s) => this.send(s, context.sampleRate, session), () => this.interim("Hearing you…"));
      const node = context.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => {
        if (!this.paused) this.segmenter?.push(e.inputBuffer.getChannelData(0));
      };
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination);
      this.node = node;
    } catch (err) {
      if (session === this.session) this.fail(err instanceof Error ? err.name : "unreachable");
    }
  }

  private send(samples: Float32Array, rate: number, session: number) {
    this.interim("Transcribing…");
    const body = encodeWav(samples, rate);
    const query = new URLSearchParams({ lang: this.lang });
    for (const k of this.keyterms().slice(0, 30)) query.append("k", k);
    // One at a time, so commands arrive in the order they were spoken.
    this.sending = this.sending.then(async () => {
      if (session !== this.session) return;
      try {
        const res = await fetch(`${ENDPOINT}?${query}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body, signal: AbortSignal.timeout(8000) });
        const data = (await res.json().catch(() => ({}))) as { transcript?: string; fallback?: boolean };
        if (session !== this.session || this.paused) return;
        if (!res.ok || data.fallback) return this.fail(`HTTP ${res.status}`);
        if (data.transcript) this.final(data.transcript);
        else this.interim("");
      } catch {
        if (session === this.session) this.fail("network");
      }
    });
  }

  pause() {
    if (!this.active || this.paused) return;
    this.paused = true;
    this.segmenter?.reset();
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = false));
    this.state("paused");
  }

  resume() {
    if (!this.active || !this.paused) return;
    this.paused = false;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = true));
    this.state("listening");
  }

  stop() {
    this.release();
    this.state("idle");
  }

  private release() {
    this.session++;
    this.active = false;
    this.paused = false;
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close().catch(noop);
    this.node = null;
    this.stream = null;
    this.context = null;
    this.segmenter = null;
  }

  private fail(reason: string) {
    this.release();
    this.onFail(reason);
  }
}
