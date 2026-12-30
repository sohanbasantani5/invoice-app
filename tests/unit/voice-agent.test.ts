import { JSDOM } from "jsdom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseCommand } from "@/lib/voice/command-parser";
import { findSaveButton, pickWaiting, setNativeValue } from "@/lib/voice/dom-executor";
import { FallbackSpeechProvider } from "@/lib/voice/fallback-provider";
import { cleanValue, isFastPath, parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { isCancel, matchOption } from "@/lib/voice/option-match";
import { scanScreen } from "@/lib/voice/screen-scanner";
import { encodeWav, Segmenter } from "@/lib/voice/utterance";
import { POST } from "@/app/api/voice/transcribe/route";

const HTML = `<main>
  <label><span><span>Show email on invoice</span><span>Prints it</span></span><span><input type="checkbox" role="switch" class="sr-only" id="sw"></span></label>
  <label for="em">Email</label><input id="em" type="email" value="a@b.com">
  <div><label for="cp">Contact person</label><input id="cp" value="Priya"></div>
  <div><p>Rate (₹)</p><div><input id="rate" placeholder="0.00"></div></div>
  <label for="dt">Document type</label>
  <select id="dt"><option value="tax_invoice">Tax invoice</option><option value="credit_note">Credit note</option></select>
  <ul role="listbox"><li role="option">Maharashtra</li><li role="option">Gujarat</li></ul>
  <button data-date="2026-01-24" aria-label="24 Jan 2026">24</button>
  <button disabled>Off</button>
  <div aria-hidden="true"><button>Hidden</button></div>
  <form><input id="biz" aria-label="Business / trade name"><button type="submit">Save changes</button></form>
</main>`;

const all = () => true;
const page = () => new JSDOM(HTML).window.document;

beforeAll(() => {
  const w = new JSDOM("").window;
  vi.stubGlobal("Event", w.Event);
});

describe("screen scanner", () => {
  const doc = page();
  const scan = scanScreen(doc, (el) => !el.closest("[aria-hidden]"));
  const by = (label: string) => scan.items.find((i) => i.label === label);
  it("labels and classifies controls", () => {
    expect(by("Show email on invoice")).toMatchObject({ kind: "toggle_switch", checked: false });
    expect(by("Email")).toMatchObject({ kind: "input", value: "(filled)" });
    expect(by("Contact person")).toMatchObject({ kind: "input", value: "Priya" });
    expect(by("Rate (₹)")?.kind).toBe("input");
    expect(by("Document type")).toMatchObject({ kind: "select", options: ["Tax invoice", "Credit note"] });
    expect(by("24 Jan 2026")?.kind).toBe("day");
    expect(by("Maharashtra")?.kind).toBe("option");
    expect(by("Off")).toBeUndefined();
    expect(by("Hidden")).toBeUndefined();
  });
  it("puts open options first and maps ids back to elements", () => {
    expect(scan.items[0].kind).toBe("option");
    expect(scan.map.get(by("Contact person")!.id)?.id).toBe("cp");
  });
});

describe("universal action validator", () => {
  const elements = [
    { id: "e1", kind: "toggle_switch", label: "Show email on invoice" },
    { id: "e2", kind: "input", label: "Email" },
    { id: "e3", kind: "select", label: "Document type" },
    { id: "e4", kind: "button", label: "Sign out" },
    { id: "e5", kind: "button", label: "Delete invoice" },
  ];
  const req = (transcript: string) => parseIntentRequest({ transcript, elements, items: [{ name: "a" }] })!;
  const run = (transcript: string, ...actions: object[]) => sanitizeActions({ actions }, req(transcript));

  it("handles fill, toggle, select and click on known ids", () => {
    expect(run("x", { type: "fill", targetId: "e2", value: "z@z.com" })).toHaveLength(1);
    expect(run("x", { type: "toggle", targetId: "e1", state: "on" })).toHaveLength(1);
    expect(run("x", { type: "select", targetId: "e3", optionText: "Credit note" })).toHaveLength(1);
    expect(run("x", { type: "click", targetId: "e3", waitForNext: true })[0]).toMatchObject({ waitForNext: true });
  });
  it("rejects unknown ids and wrong kinds", () => {
    expect(run("x", { type: "click", targetId: "e99" })).toEqual([]);
    expect(run("x", { type: "toggle", targetId: "e2" })).toEqual([]);
    expect(run("x", { type: "fill", targetId: "e1", value: "y" })).toEqual([]);
    expect(run("turn on show email", { type: "fill", targetId: "e2", value: "on" })).toEqual([]);
  });
  it("needs the verb for risky buttons", () => {
    expect(run("open the menu", { type: "click", targetId: "e4" })).toEqual([]);
    expect(run("sign out", { type: "click", targetId: "e4" })).toHaveLength(1);
    expect(run("cut the client name", { type: "click", targetId: "e5" })).toEqual([]);
  });
  it("only adds items when asked to", () => {
    const add = { type: "add_items", names: ["Show"] };
    expect(run("show me the items", add)).toEqual([]);
    expect(run("add item Show", add)).toHaveLength(1);
  });
  it("accepts the navigate and scroll shapes", () => {
    expect(run("x", { type: "navigate", to: "/settings", settingsTab: "payments" })).toEqual([{ type: "navigate", path: "/settings?tab=payments" }]);
    expect(run("x", { type: "scroll", direction: "down" })).toEqual([{ type: "scroll", to: "down" }]);
  });
  it("drops a second fill for a field that was never named", () => {
    const request = parseIntentRequest({
      transcript: "honda contact person write the name of the girl priya",
      elements: [{ id: "e1", kind: "input", label: "Client / company name" }, { id: "e2", kind: "input", label: "Contact person" }],
    })!;
    const out = sanitizeActions({ actions: [{ type: "fill", targetId: "e1", value: "Honda" }, { type: "fill", targetId: "e2", value: "Priya" }] }, request);
    expect(out).toEqual([{ type: "fill", targetId: "e2", value: "Priya" }]);
  });
  it("strips leftover filler from values", () => {
    expect(cleanValue("Girl Priya")).toBe("Priya");
    expect(cleanValue("write the name of the girl Priya")).toBe("Priya");
  });
});

describe("waiting mode", () => {
  it("picks the option named next, including mishearings", async () => {
    const doc = page();
    const clicked = vi.fn();
    doc.querySelectorAll("li")[0].addEventListener("click", clicked);
    const trigger = doc.getElementById("cp")!;
    const out = await pickWaiting({ trigger, label: "State" }, "mother store", all);
    expect(out?.message).toBe("State: Maharashtra");
    expect(clicked).toHaveBeenCalled();
    expect(await pickWaiting({ trigger, label: "State" }, "banana", all)).toBeNull();
  });
  it("chooses in a native select", async () => {
    const select = page().getElementById("dt") as HTMLSelectElement;
    const out = await pickWaiting({ trigger: select, label: "Document type" }, "credit note", all);
    expect(select.value).toBe("credit_note");
    expect(out?.message).toBe("Document type: Credit note");
  });
  it("knows cancel words and refuses unclear matches", () => {
    expect(isCancel("Never mind.")).toBe(true);
    expect(isCancel("credit note")).toBe(false);
    expect(matchOption("note", ["Credit note", "Debit note"])).toBe(-1);
  });
});

describe("executor helpers", () => {
  it("sets values with input and change events", () => {
    const input = page().getElementById("cp") as HTMLInputElement;
    const seen: string[] = [];
    input.addEventListener("input", () => seen.push("input"));
    input.addEventListener("change", () => seen.push("change"));
    setNativeValue(input, "");
    expect([input.value, ...seen]).toEqual(["", "input", "change"]);
  });
  it("finds the Save button of the edited form", () => {
    const doc = page();
    expect(findSaveButton(doc.getElementById("biz"), doc, all)?.textContent).toBe("Save changes");
  });
});

describe("fast path", () => {
  it("sends only exact short commands to the local parser", () => {
    for (const s of ["the invoice", "An invoice.", "invoice", "scroll down"]) {
      expect(isFastPath(s)).toBe(true);
    }
    for (const s of ["the invoice", "an invoice", "invoice"]) expect(parseCommand(s)).toEqual([{ type: "navigate", path: "/invoices" }]);
    expect(parseCommand("नया इनवॉइस")).toEqual([{ type: "navigate", path: "/invoices/new" }]);
    for (const s of ["show email on invoice", "cut the client name", "change from Priya to Sohan"]) expect(isFastPath(s)).toBe(false);
  });
});

describe("speech", () => {
  it("cuts one utterance on silence and writes a 16 kHz WAV", () => {
    const out: Float32Array[] = [];
    const seg = new Segmenter(48000, (s) => out.push(s));
    const block = (v: number) => new Float32Array(4800).fill(v); // 100 ms
    for (let i = 0; i < 20; i++) seg.push(block(0));
    for (let i = 0; i < 5; i++) seg.push(block(0.2));
    for (let i = 0; i < 11; i++) seg.push(block(0));
    expect(out).toHaveLength(1);
    expect(out[0].length / 48000).toBeLessThan(2.4);
    expect(new DataView(encodeWav(out[0], 48000)).getUint32(24, true)).toBe(16000);
  });
  it("switches to browser speech when Deepgram fails", () => {
    const make = () => ({
      start: vi.fn(), stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), setLanguage: vi.fn(), isSupported: () => true,
      onInterim: vi.fn(), onFinal: vi.fn(), onError: vi.fn(), onStateChange: vi.fn(), onFail: (() => {}) as (r: string) => void,
    });
    const primary = make();
    const backup = make();
    const p = new FallbackSpeechProvider(primary, backup);
    p.start();
    primary.onFail("HTTP 502");
    expect(backup.start).toHaveBeenCalled();
    p.stop();
    expect(backup.stop).toHaveBeenCalled();
  });
});

describe("POST /api/voice/transcribe", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("falls back when DEEPGRAM_API_KEY is empty", async () => {
    vi.stubEnv("DEEPGRAM_API_KEY", "");
    const res = await POST(new Request("http://x/api/voice/transcribe", { method: "POST", body: "a" }));
    expect(await res.json()).toEqual({ fallback: true });
  });
});
