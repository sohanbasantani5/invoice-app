import { describe, expect, it, vi } from "vitest";
import { applyAddItems, matchClient, pickTargetLine } from "@/lib/voice/editor-actions";
import { emitVoiceAction, subscribeVoiceActions } from "@/lib/voice/voice-bus";
import { WebSpeechProvider, type RecognitionLike } from "@/lib/voice/speech-provider";

describe("voice bus", () => {
  it("returns null with no subscriber, delivers to subscribers, and unsubscribes", () => {
    expect(emitVoiceAction({ type: "save" })).toBeNull();
    const h = vi.fn(() => "Saving");
    const off = subscribeVoiceActions(h);
    expect(emitVoiceAction({ type: "save" })).toEqual({ ok: true, message: "Saving" });
    expect(h).toHaveBeenCalledWith({ type: "save" });
    off();
    expect(emitVoiceAction({ type: "save" })).toBeNull();
  });
});

describe("editor action helpers", () => {
  const mk = () => ({ name: "", rate: "" });
  it("reuses the first blank row, then appends", () => {
    const r = applyAddItems([mk()], ["A", "B", "C"], mk);
    expect(r.lines.map((l) => l.name)).toEqual(["A", "B", "C"]);
    expect(r.lastIndex).toBe(2);
    const r2 = applyAddItems([{ name: "X", rate: "5" }, mk()], ["Y"], mk);
    expect(r2.lines.map((l) => l.name)).toEqual(["X", "Y"]);
  });
  it("picks the active line, else the last named line", () => {
    const lines = [{ name: "A", rate: "" }, { name: "B", rate: "" }, mk()];
    expect(pickTargetLine(lines, 0)).toBe(0);
    expect(pickTargetLine(lines, -1)).toBe(1);
    expect(pickTargetLine([], -1)).toBe(-1);
  });
  it("matches clients by exact then partial name", () => {
    const cs = [{ name: "Fame Fusion Pvt Ltd" }, { name: "Acme" }];
    expect(matchClient(cs, "acme")?.name).toBe("Acme");
    expect(matchClient(cs, "fame fusion")?.name).toBe("Fame Fusion Pvt Ltd");
    expect(matchClient(cs, "nobody")).toBeNull();
  });
});

class FakeRec implements RecognitionLike {
  static instances: FakeRec[] = [];
  lang = "";
  interimResults = false;
  continuous = false;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;
  started = 0;
  constructor() {
    FakeRec.instances.push(this);
  }
  start() {
    this.started++;
  }
  stop() {
    this.onend?.();
  }
}

describe("WebSpeechProvider", () => {
  it("reports unsupported without a recognizer and errors on start", () => {
    const p = new WebSpeechProvider(null);
    const err = vi.fn();
    p.onError(err);
    expect(p.isSupported()).toBe(false);
    p.start();
    expect(err).toHaveBeenCalledWith("Voice works in Chrome or Edge");
  });

  it("configures the recognizer, emits interim and final text, restarts on end, switches language", () => {
    FakeRec.instances = [];
    const p = new WebSpeechProvider(FakeRec);
    const interim = vi.fn();
    const final = vi.fn();
    const state = vi.fn();
    p.onInterim(interim);
    p.onFinal(final);
    p.onStateChange(state);
    p.start();
    const first = FakeRec.instances[0];
    expect(first.lang).toBe("en-IN");
    expect(first.interimResults).toBe(true);
    expect(first.continuous).toBe(true);
    expect(state).toHaveBeenLastCalledWith("listening");

    first.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "save ka" } }] });
    expect(interim).toHaveBeenCalledWith("save ka");
    first.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: " save kar do " } }] });
    expect(final).toHaveBeenCalledWith("save kar do");

    first.onend?.(); // browser ended the session: provider reopens
    expect(FakeRec.instances).toHaveLength(2);

    p.setLanguage("hi-IN"); // stops the live session; onend reopens with the new language
    expect(FakeRec.instances.at(-1)?.lang).toBe("hi-IN");

    p.stop();
    expect(state).toHaveBeenLastCalledWith("idle");
    const count = FakeRec.instances.length;
    FakeRec.instances.at(-1)?.onend?.();
    expect(FakeRec.instances).toHaveLength(count);
  });

  it("ignores no-speech and reports permission errors", () => {
    FakeRec.instances = [];
    const p = new WebSpeechProvider(FakeRec);
    const err = vi.fn();
    p.onError(err);
    p.start();
    const rec = FakeRec.instances[0];
    rec.onerror?.({ error: "no-speech" });
    expect(err).not.toHaveBeenCalled();
    rec.onerror?.({ error: "not-allowed" });
    expect(err).toHaveBeenCalledWith("Microphone permission denied");
  });
});

describe("fuzzy saved-client matching", () => {
  const cs = [{ name: "Famefusion" }, { name: "Acme Traders" }, { name: "Gunj Media" }];
  it("maps a Chrome mishearing to the saved client", () => {
    expect(matchClient(cs, "frame")?.name).toBe("Famefusion");
    expect(matchClient(cs, "fame")?.name).toBe("Famefusion");
    expect(matchClient(cs, "akme")?.name).toBe("Acme Traders");
  });
  it("does not pick a client when nothing is close or two are equally close", () => {
    expect(matchClient(cs, "zebra")).toBeNull();
    expect(matchClient([{ name: "Fame One" }, { name: "Fame Two" }], "fram")).toBeNull();
  });
});
