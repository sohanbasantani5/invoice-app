/** Splits a microphone stream into utterances by loudness, and encodes them as 16 kHz WAV. Pure. */
export const TARGET_RATE = 16000;
/** Quiet this long ends an utterance, so a short pause mid-sentence doesn't cut a command in half. */
export const SILENCE_END_MS = 1000;
const PREROLL_MS = 300;
const MIN_VOICE_MS = 200;
const MAX_MS = 15000;

export class Segmenter {
  private chunks: Float32Array[] = [];
  private floor = 0.004;
  private speaking = false;
  private voicedMs = 0;
  private quietMs = 0;
  private totalMs = 0;

  constructor(
    private readonly rate: number,
    private readonly onUtterance: (samples: Float32Array) => void,
    private readonly onSpeechStart: () => void = () => {},
  ) {}

  push(input: Float32Array) {
    const ms = (input.length / this.rate) * 1000;
    let sum = 0;
    for (const v of input) sum += v * v;
    const rms = Math.sqrt(sum / input.length);
    const loud = rms > Math.max(0.012, this.floor * 3);
    this.chunks.push(input.slice());
    this.totalMs += ms;
    if (!this.speaking) {
      if (!loud) this.floor = this.floor * 0.95 + rms * 0.05;
      // Keep only a short lead-in while quiet, so the first syllable isn't clipped.
      while (this.chunks.length > 1 && this.totalMs - (this.chunks[0].length / this.rate) * 1000 >= PREROLL_MS) {
        this.totalMs -= (this.chunks.shift()!.length / this.rate) * 1000;
      }
      if (!loud) return;
      this.speaking = true;
      this.onSpeechStart();
    }
    if (loud) {
      this.voicedMs += ms;
      this.quietMs = 0;
    } else this.quietMs += ms;
    if (this.quietMs >= SILENCE_END_MS || this.totalMs >= MAX_MS) this.flush();
  }

  flush() {
    const { chunks, voicedMs } = this;
    this.reset();
    if (voicedMs < MIN_VOICE_MS) return;
    const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    this.onUtterance(all);
  }

  reset() {
    this.chunks = [];
    this.speaking = false;
    this.voicedMs = this.quietMs = this.totalMs = 0;
  }
}

export function encodeWav(samples: Float32Array, rate: number): ArrayBuffer {
  const step = Math.max(1, rate / TARGET_RATE);
  const outRate = Math.round(rate / step);
  const n = Math.floor(samples.length / step);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, outRate, true);
  v.setUint32(28, outRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // Average the source samples that make up this one (a cheap low-pass while downsampling).
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j] ?? 0;
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 0x7fff, true);
  }
  return buf;
}
