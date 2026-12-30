/**
 * Speaks a short cue aloud. The microphone is paused while it plays (plus a short tail), so the assistant
 * never hears its own voice as a command. Pure of React; the browser pieces can be replaced in tests.
 */
export type SpeakerDeps = {
  pause: () => void;
  resume: () => void;
  tailMs?: number;
  synth?: Pick<SpeechSynthesis, "speak" | "cancel"> | null;
  utterance?: (text: string) => SpeechSynthesisUtterance;
};

export function createSpeaker(deps: SpeakerDeps) {
  const tail = deps.tailMs ?? 300;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let token = 0;

  const synth = () => (deps.synth !== undefined ? deps.synth : typeof window !== "undefined" ? (window.speechSynthesis ?? null) : null);
  const make = (text: string) => (deps.utterance ? deps.utterance(text) : new SpeechSynthesisUtterance(text));

  /** Stops speaking right away. Listening is NOT resumed: the caller (Stop, Mute) decides what happens next. */
  function cancel() {
    token++;
    if (timer) clearTimeout(timer);
    timer = null;
    synth()?.cancel();
  }

  /** Returns false when this browser can't speak. */
  function speak(text: string): boolean {
    const s = synth();
    if (!s) return false;
    cancel();
    const mine = ++token;
    const u = make(text);
    u.lang = "en-IN";
    const finish = () => {
      if (mine !== token) return;
      timer = setTimeout(() => {
        if (mine === token) deps.resume();
      }, tail);
    };
    u.onend = finish;
    u.onerror = finish;
    deps.pause();
    s.speak(u);
    return true;
  }

  return { speak, cancel };
}
