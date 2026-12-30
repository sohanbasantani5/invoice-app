import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceAgent, type AgentHost } from "@/lib/voice/agent";
import { AVATAR_LOOKS, avatarName } from "@/lib/profile/avatar-looks";
import { matchAvatar } from "@/lib/voice/avatar-match";
import { parseCommand } from "@/lib/voice/command-parser";
import { cursor } from "@/lib/voice/cursor-store";
import { blocksClient, parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { routeLocal } from "@/lib/voice/local-router";
import { scanScreen } from "@/lib/voice/screen-scanner";
import { createSpeaker } from "@/lib/voice/speak";
import { provideVoiceContext, subscribeVoiceActions } from "@/lib/voice/voice-bus";

const all = () => true;
const fetchSpy = vi.fn();

function mount(html: string, path = "/invoices/new", activation = false) {
  const { window } = new JSDOM(html, { url: `http://app.test${path}` });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("KeyboardEvent", window.KeyboardEvent);
  vi.stubGlobal("navigator", { userActivation: { isActive: activation } });
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  vi.stubGlobal("fetch", fetchSpy);
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 10, right: 110, width: 100, height: 40 }) as DOMRect;
  return window.document;
}

const host = (over: Partial<AgentHost> = {}): AgentHost => ({ shell: vi.fn(() => "ok"), push: vi.fn(), thinking: vi.fn(), ...over });

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled(); // every case here is handled locally
  vi.unstubAllGlobals();
});

describe("due-date commands never touch the client", () => {
  const elements = [
    { id: "e1", kind: "input", label: "Client / company name", value: "Acme" },
    { id: "e2", kind: "button", label: "Clear client" },
    { id: "e3", kind: "input", label: "Due date" },
  ];
  const run = (transcript: string, ...actions: object[]) => sanitizeActions({ actions }, parseIntentRequest({ transcript, elements })!);

  it("drops clear / fill / set-client actions when only dates were mentioned", () => {
    for (const phrase of ["change duration to 15 days", "set the due date to on receipt", "due date 7 days", "reference date tomorrow"]) {
      expect(run(phrase, { type: "click", targetId: "e2" })).toEqual([]);
      expect(run(phrase, { type: "fill", targetId: "e1", value: "" })).toEqual([]);
      expect(run(phrase, { type: "set_client", name: "Acme" })).toEqual([]);
    }
    expect(run("due date 7 days", { type: "fill", targetId: "e3", value: "x" })).toHaveLength(1);
  });
  it("allows it when the client is named", () => {
    expect(run("clear client", { type: "click", targetId: "e2" })).toHaveLength(1);
    expect(run("remove the customer, due in 7 days", { type: "fill", targetId: "e1", value: "" })).toHaveLength(1);
    expect(blocksClient("cut the client name", "Client / company name")).toBe(false);
  });
});

describe("custom client name vs saved client picker", () => {
  it("types a name of your own with no picker", async () => {
    mount(`<main><input id="buyer-name"></main>`);
    const seen = vi.fn(() => "ok");
    const off = subscribeVoiceActions(seen);
    const agent = new VoiceAgent(host());
    for (const phrase of ["write customer name Rahul", "type client name rahul", "set the client name to Rahul"]) {
      seen.mockClear();
      await agent.handle(phrase);
      expect(seen).toHaveBeenCalledWith({ type: "set_client", name: "Rahul", custom: true });
      expect(agent.isWaiting).toBe(false);
    }
    off();
  }, 20000);

  it("shows the saved-client picker only for select / choose / show", async () => {
    mount(`<main></main>`);
    const off = provideVoiceContext(() => ({ savedClients: ["Acme Traders", "Famefusion"], items: [] }));
    const seen = vi.fn(() => "ok");
    const offBus = subscribeVoiceActions(seen);
    for (const phrase of ["select client", "choose a customer", "show clients", "change client"]) expect(routeLocal(phrase)).toEqual({ kind: "clientPicker" });
    expect(routeLocal("write customer name Rahul")).toEqual({ kind: "clientName", value: "Rahul" });
    const agent = new VoiceAgent(host());
    await agent.handle("select client");
    expect(agent.isWaiting).toBe(true);
    expect(cursor.get().options).toEqual(["Acme Traders", "Famefusion"]);
    await agent.handle("second");
    expect(seen).toHaveBeenCalledWith({ type: "set_client", name: "Famefusion" });
    expect(agent.isWaiting).toBe(false);
    off();
    offBus();
  }, 20000);
});

describe("long dropdown: show me more options", () => {
  it("opens the real dropdown, shows the count and speaks, without any theme change", async () => {
    const doc = mount(`<main><select id="doc_type" aria-label="Place of supply">${Array.from({ length: 38 }, (_, i) => `<option>State ${i + 1}</option>`).join("")}</select></main>`);
    const select = doc.getElementById("doc_type") as HTMLSelectElement;
    const showPicker = vi.fn(() => {
      throw new Error("NotAllowedError");
    });
    Object.defineProperty(select, "showPicker", { value: showPicker });
    const speak = vi.fn(() => true);
    const h = host({ speak });
    const agent = new VoiceAgent(h);
    await agent.handle("show me the document types");
    expect(agent.isWaiting).toBe(true);
    expect(cursor.get().options).toHaveLength(38);

    const message = await agent.handle("show me more options");
    expect(message).toBe("38 options here — please pick one yourself, or say the state name");
    expect(showPicker).toHaveBeenCalled(); // tried, and the refusal was swallowed
    expect(doc.activeElement).toBe(select);
    expect(cursor.get().message).toBe(message);
    expect(cursor.get().options).toEqual([]); // the cramped card is gone
    expect(speak).toHaveBeenCalledWith("There are too many options here. Please select one yourself, or say the name.");
    expect(h.shell).not.toHaveBeenCalled();
    expect(agent.isWaiting).toBe(true); // saying the name still works
    await agent.handle("state 12");
    expect(select.value).toBe("State 12");
  }, 20000);

  it("a short list just says it is all there", async () => {
    mount(`<main><select id="doc_type" aria-label="Document type"><option>Tax invoice</option><option>Credit note</option></select></main>`);
    const agent = new VoiceAgent(host());
    await agent.handle("how many document types");
    expect(await agent.handle("more options")).toContain("whole list");
  }, 20000);

  it("the spoken cue pauses the microphone and resumes after a short tail", () => {
    vi.useFakeTimers();
    const pause = vi.fn();
    const resume = vi.fn();
    const spoken: { text: string; onend?: () => void }[] = [];
    const synth = { speak: (u: SpeechSynthesisUtterance) => spoken.push({ text: u.text, onend: u.onend as never }), cancel: vi.fn() };
    const speaker = createSpeaker({ pause, resume, synth, utterance: (text) => ({ text }) as SpeechSynthesisUtterance });
    expect(speaker.speak("hello")).toBe(true);
    expect(pause).toHaveBeenCalledOnce();
    expect(resume).not.toHaveBeenCalled();
    spoken[0].onend!();
    vi.advanceTimersByTime(299);
    expect(resume).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(resume).toHaveBeenCalledOnce();

    // Stop / Mute while it talks: silence at once and never resume on its own.
    speaker.speak("again");
    speaker.cancel();
    spoken[1].onend?.();
    vi.advanceTimersByTime(1000);
    expect(synth.cancel).toHaveBeenCalled();
    expect(resume).toHaveBeenCalledOnce();
    expect(createSpeaker({ pause, resume, synth: null }).speak("x")).toBe(false);
    vi.useRealTimers();
  });
});

describe("avatars", () => {
  it("keeps the spoken order and colours in step with the picker", () => {
    const ids = [...readFileSync("src/components/profile/preset-avatars.tsx", "utf8").matchAll(/^ {4}id: "([a-z-]+)",/gm)].map((m) => m[1]);
    expect(AVATAR_LOOKS.map((a) => a.id)).toEqual(ids);
    expect(avatarName(5)).toBe("Avatar 6 — pink, star sparkles");
  });
  it("matches by position and by colour", () => {
    for (const q of ["6th", "sixth", "6", "pink", "rose"]) expect(matchAvatar(q)).toEqual({ kind: "one", index: 5 });
    expect(matchAvatar("12th")).toEqual({ kind: "one", index: 11 });
    expect(matchAvatar("13th").kind).toBe("none");
    expect(matchAvatar("yellow")).toEqual({ kind: "one", index: 6 });
    expect(matchAvatar("cat")).toEqual({ kind: "one", index: 8 });
    expect(matchAvatar("purple")).toMatchObject({ kind: "many", indexes: [3, 7, 8] });
  });
  it("clicks the 6th avatar for '6th avatar' and 'select the pink'", async () => {
    const buttons = AVATAR_LOOKS.map((a, i) => `<button data-voice-avatar="${a.id}" aria-label="${avatarName(i)}"></button>`).join("");
    const doc = mount(`<main>${buttons}</main>`, "/settings");
    const clicked = vi.fn();
    doc.querySelectorAll("button").forEach((b, i) => b.addEventListener("click", () => clicked(i)));
    for (const phrase of ["6th avatar", "select the 6th avatar", "sixth avatar", "avatar 6", "pink avatar", "select the pink"]) {
      clicked.mockClear();
      expect(routeLocal(phrase)).toMatchObject({ kind: "avatar" });
      await new VoiceAgent(host()).handle(phrase);
      expect(clicked.mock.calls).toEqual([[5]]);
    }
  }, 30000);
  it("asks which one when a colour fits several", async () => {
    const doc = mount(`<main>${AVATAR_LOOKS.map((a) => `<button data-voice-avatar="${a.id}"></button>`).join("")}</main>`, "/settings");
    const clicked = vi.fn();
    doc.querySelectorAll("button").forEach((b, i) => b.addEventListener("click", () => clicked(i)));
    const agent = new VoiceAgent(host());
    await agent.handle("purple avatar");
    expect(agent.isWaiting).toBe(true);
    expect(cursor.get().options).toHaveLength(3);
    await agent.handle("second");
    expect(clicked.mock.calls).toEqual([[7]]);
  }, 20000);
  it("hands 'select the pink' to the normal handlers when no avatars are on screen", async () => {
    mount(`<main></main>`, "/invoices/new");
    fetchSpy.mockResolvedValueOnce(Response.json({ fallback: true }));
    await new VoiceAgent(host()).handle("select the pink");
    expect(fetchSpy).toHaveBeenCalledOnce(); // went on to the brain instead of failing locally
    fetchSpy.mockClear();
  });
});

describe("logo and signature uploads", () => {
  const html = `<main><button data-voice-upload="logo" aria-label="Upload custom logo"></button><input type="file" data-voice-upload-input="logo"></main>`;
  it("points at the button when the browser would block the picker", async () => {
    const doc = mount(html, "/settings", false);
    const input = doc.querySelector("input")!;
    input.click = vi.fn();
    expect(routeLocal("change logo")).toEqual({ kind: "upload", what: "logo" });
    expect(await new VoiceAgent(host()).handle("upload logo")).toBe("Click here to choose your logo file");
    expect(input.click).not.toHaveBeenCalled();
    expect(cursor.get().message).toBe("Click here to choose your logo file");
    cursor.hide();
  }, 20000);
  it("opens the picker when the browser allows it", async () => {
    const doc = mount(html, "/settings", true);
    const showPicker = vi.fn();
    Object.defineProperty(doc.querySelector("input")!, "showPicker", { value: showPicker });
    expect(await new VoiceAgent(host()).handle("upload logo")).toBe("Choose your logo file");
    expect(showPicker).toHaveBeenCalled();
  }, 20000);
});

describe("dialogs: modal scoping, download, stale questions", () => {
  const LIST = `<main><table>
    <tr data-voice-row="INV/2026-27/007" data-voice-client="Acme"><td><button aria-label="Preview invoice" data-voice-row-action="view" id="eye"></button></td></tr>
    <tr data-voice-row="INV/2026-27/006" data-voice-client="Beta"></tr></table></main>`;
  const DIALOG = `<div role="dialog" id="dlg"><button aria-label="Download PDF" id="dl"></button><a href="/x" aria-label="Edit invoice" id="ed"></a><button aria-label="Close preview" id="cl"></button></div>`;

  it("scans only inside the top-most dialog", () => {
    const doc = mount(`${LIST}${DIALOG}`);
    const labels = scanScreen(doc, all).items.map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(["Download PDF", "Edit invoice", "Close preview"]));
    expect(labels).not.toContain("Preview invoice");
    expect(scanScreen(mount(LIST), all).items.map((i) => i.label)).toContain("Preview invoice");
  });

  it("download / edit / close act on the dialog", async () => {
    const doc = mount(`${LIST}${DIALOG}`, "/invoices");
    const clicks: string[] = [];
    for (const id of ["dl", "ed", "cl"]) doc.getElementById(id)!.addEventListener("click", (e) => { e.preventDefault(); clicks.push(id); });
    const agent = new VoiceAgent(host());
    for (const phrase of ["download PDF", "download the PDF", "edit invoice", "close"]) await agent.handle(phrase);
    expect(clicks).toEqual(["dl", "dl", "ed", "cl"]);
  }, 30000);

  it("a dialog opening clears a stale 'Which one?' card", async () => {
    const doc = mount(`<main><select id="doc_type"><option>A</option><option>B</option></select></main>`, "/invoices");
    const agent = new VoiceAgent(host());
    await agent.handle("show me the document types");
    expect(agent.isWaiting).toBe(true);
    doc.body.insertAdjacentHTML("beforeend", DIALOG);
    await agent.handle("close");
    expect(agent.isWaiting).toBe(false);
    expect(cursor.get().options).toEqual([]);
  }, 20000);

  it("on the list, 'download PDF' opens the latest preview and presses Download PDF", async () => {
    const doc = mount(LIST, "/invoices");
    const clicked = vi.fn();
    doc.getElementById("eye")!.addEventListener("click", () => doc.body.insertAdjacentHTML("beforeend", DIALOG.replace('id="dl"', 'id="dl2"')));
    for (const phrase of ["download pdf", "download the latest invoice pdf", "download pdf for INV/2026-27/007", "download pdf for acme"]) {
      doc.getElementById("dlg")?.remove();
      expect(routeLocal(phrase)).not.toBeNull();
      const done = new Promise<void>((resolve) => {
        const poll = setInterval(() => {
          const b = doc.getElementById("dl2");
          if (b && !b.dataset.hooked) {
            b.dataset.hooked = "1";
            b.addEventListener("click", () => {
              clicked(phrase);
              clearInterval(poll);
              resolve();
            });
          }
        }, 20);
      });
      await new VoiceAgent(host()).handle(phrase);
      await done;
    }
    expect(clicked).toHaveBeenCalledTimes(4);
  }, 60000);
});

describe('"more" scrolls the open popup and never changes the theme', () => {
  it("scrolls the gallery inside All templates", async () => {
    const doc = mount(`<main><div id="gallery" data-voice-scroll style="overflow-y:auto"></div></main>`);
    const gallery = doc.getElementById("gallery")!;
    Object.defineProperties(gallery, { scrollHeight: { value: 1600 }, clientHeight: { value: 400 }, scrollTop: { value: 100, writable: true } });
    const scrollTo = vi.fn();
    (gallery as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo;
    window.scrollTo = vi.fn();
    const h = host();
    const agent = new VoiceAgent(h);
    for (const phrase of ["more", "a bit more", "keep scrolling", "down more"]) await agent.handle(phrase);
    expect(scrollTo).toHaveBeenCalledTimes(4);
    expect(scrollTo.mock.calls[0][0]).toMatchObject({ top: 420 }); // 100 + min(400, 80% of the 400px pane)
    await agent.handle("more up");
    expect(scrollTo.mock.calls[4][0].top).toBeLessThan(100);
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(h.shell).not.toHaveBeenCalled(); // the shell is where themes change
  }, 20000);

  it("with nothing open and no recent scroll it asks, and never touches the theme", async () => {
    mount(`<main></main>`);
    const h = host();
    expect(await new VoiceAgent(h).handle("more")).toContain("More of what");
    expect(h.shell).not.toHaveBeenCalled();
  });

  it("'more' alone is not a theme command anywhere", () => {
    expect(parseCommand("more").every((a) => a.type !== "theme")).toBe(true);
    expect(parseCommand("a bit more")).not.toContainEqual(expect.objectContaining({ type: "theme" }));
    for (const [phrase, mode] of [["dark mode", "dark"], ["light mode", "light"], ["toggle theme", "toggle"], ["switch theme", "toggle"], ["change theme", "toggle"]] as const) {
      expect(parseCommand(phrase)).toEqual([{ type: "theme", mode }]);
    }
    const request = parseIntentRequest({ transcript: "more", elements: [] })!;
    expect(sanitizeActions({ actions: [{ type: "theme", mode: "toggle" }] }, request)).toEqual([]);
    expect(sanitizeActions({ actions: [{ type: "theme", mode: "dark" }] }, parseIntentRequest({ transcript: "dark mode" })!)).toHaveLength(1);
  });
});
