import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceAgent, type AgentHost } from "@/lib/voice/agent";
import { cursor } from "@/lib/voice/cursor-store";
import { clippedByParent, findSaveButton } from "@/lib/voice/dom-executor";
import { routeLocal } from "@/lib/voice/local-router";
import { matchOption } from "@/lib/voice/option-match";
import { findScrollTarget } from "@/lib/voice/scroll";
import { scanScreen } from "@/lib/voice/screen-scanner";
import { findRow, findSwitch, lastOpenPanel, panelPill } from "@/lib/voice/targets";
import { matchTemplate, TEMPLATE_TAGS } from "@/lib/voice/template-tags";
import { provideVoiceContext, subscribeVoiceActions } from "@/lib/voice/voice-bus";

const all = () => true;
const EDITOR = `<main>
  <button data-voice-kind="section_panel" data-voice-panel="payment" data-voice-label="Bank, UPI &amp; Signature" aria-expanded="true" aria-controls="pay" data-opened-at="5">Bank</button>
  <div id="pay"><label><span><span>Show bank details</span></span><input type="checkbox" role="switch"></label>
    <label><span><span>Show UPI scan-to-pay QR</span></span><input type="checkbox" role="switch"></label></div>
  <button data-voice-kind="section_panel" data-voice-panel="ship" data-voice-label="Different Delivery Address" aria-expanded="true" aria-controls="ship" data-opened-at="9">Different Delivery Address</button>
  <div id="ship"><input type="checkbox" role="switch" data-voice-label="Different delivery address switch"></div>
  <input id="line-0-name" role="combobox" data-voice-label="Item 1 title (item name, line heading)">
  <input id="line-0-desc" data-voice-label="Item 1 description">
  <input id="line-0-qty" data-voice-label="Item 1 quantity">
  <select id="line-0-unit" data-voice-label="Item 1 unit (project, hours, days)"><option>nos</option><option>project</option></select>
  <input id="due_date" type="date" aria-label="Due date">
  <button data-voice-add-item data-voice-label="Add item">Add item</button>
  <button aria-label="Undo">u</button>
</main>`;

function mount(html: string) {
  const { window } = new JSDOM(html);
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("KeyboardEvent", window.KeyboardEvent);
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  // jsdom has no layout: give every element a size.
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 10, right: 110, width: 100, height: 40 }) as DOMRect;
  return window.document;
}
afterEach(() => vi.unstubAllGlobals());

const host: AgentHost = { shell: () => "ok", push: () => {}, thinking: () => {} };

describe("fast path router", () => {
  it("handles common commands without the brain", () => {
    for (const s of ["save", "save it", "Save changes."]) expect(routeLocal(s)).toEqual({ kind: "actions", actions: [{ type: "save" }] });
    for (const s of ["close", "close it", "band karo"]) expect(routeLocal(s)).toEqual({ kind: "close" });
    for (const [s, to] of [["scroll down", "down"], ["niche scroll", "down"], ["upar scroll", "up"]]) {
      expect(routeLocal(s)).toEqual({ kind: "actions", actions: [{ type: "scroll", to }] });
    }
    for (const s of ["add item", "add an extra item", "add another item", "new item"]) expect(routeLocal(s)).toEqual({ kind: "addItem" });
    for (const [s, n] of [["first", 1], ["2nd option", 2], ["teesra", 3], ["pehla", 1], ["doosra", 2]] as const) {
      expect(routeLocal(s)).toMatchObject({ kind: "ordinal", n });
    }
    expect(routeLocal("new invoice")).toEqual({ kind: "actions", actions: [{ type: "navigate", path: "/invoices/new" }] });
    expect(routeLocal("open settings")).toEqual({ kind: "actions", actions: [{ type: "navigate", path: "/settings" }] });
    expect(routeLocal("how many document types")).toEqual({ kind: "docTypes" });
    expect(routeLocal("click the three-dot button")).toEqual({ kind: "more" });
    expect(routeLocal("click the button left of download")).toEqual({ kind: "more" });
  });
  it("leaves values and multi-step requests to the brain", () => {
    for (const s of ["change the contact person to Sohan", "go to settings and change my business name", "set rate to 500"]) {
      expect(routeLocal(s)).toBeNull();
    }
  });
  it("reads invoice row commands", () => {
    expect(routeLocal("open the latest invoice")).toEqual({ kind: "row", verb: "open", position: 1, ref: null });
    expect(routeLocal("view the second invoice")).toEqual({ kind: "row", verb: "view", position: 2, ref: null });
    expect(routeLocal("duplicate the latest invoice")).toMatchObject({ verb: "duplicate", position: 1 });
    expect(routeLocal("edit INV/2026-27/007")).toMatchObject({ verb: "edit", ref: "inv/2026-27/007" });
    const doc = mount(`<table><tr data-voice-row="INV/2026-27/007"></tr><tr data-voice-row="INV/2026-27/006"></tr></table>`);
    expect(findRow(1, null, doc, all)?.getAttribute("data-voice-row")).toBe("INV/2026-27/007");
    expect(findRow(-1, null, doc, all)?.getAttribute("data-voice-row")).toBe("INV/2026-27/006");
    expect(findRow(null, "inv 2026 27 6", doc, all)?.getAttribute("data-voice-row")).toBe("INV/2026-27/006");
  });
});

describe("settings save", () => {
  const html = `<main><form><input id="biz"><button disabled>Save changes</button></form><form><input id="addr"><button>Save changes</button></form></main>`;
  it("uses the only form with unsaved changes, not the first one", () => {
    const doc = mount(html);
    expect(findSaveButton(null, doc, all)).toBe(doc.querySelectorAll("button")[1]);
  });
  it("uses the last edited form when both have changes", () => {
    const doc = mount(html.replace(" disabled", ""));
    expect(findSaveButton(doc.getElementById("addr"), doc, all)).toBe(doc.querySelectorAll("button")[1]);
  });
});

describe("dropdown ordinals", () => {
  const types = ["Tax invoice", "Credit note", "Debit note"];
  it("picks by number word, digit or last", () => {
    for (const [s, i] of [["first option", 0], ["2nd", 1], ["teesra", 2], ["second one", 1], ["last", 2], ["number 2", 1]] as const) {
      expect(matchOption(s, types)).toBe(i);
    }
    expect(matchOption("ninth", types)).toBe(-1);
  });
  it("clears the waiting card once an option is chosen", async () => {
    const doc = mount(`<main><select id="doc_type" aria-label="Document type"><option>Tax invoice</option><option>Credit note</option></select></main>`);
    const waiting = vi.fn();
    const agent = new VoiceAgent({ ...host, waiting });
    await agent.handle("show document types");
    expect(agent.isWaiting).toBe(true);
    expect(cursor.get().options).toHaveLength(2);
    await agent.handle("second option");
    expect((doc.getElementById("doc_type") as HTMLSelectElement).value).toBe("Credit note");
    expect(agent.isWaiting).toBe(false);
    expect(cursor.get()).toMatchObject({ waiting: false, options: [] });
    expect(waiting).toHaveBeenLastCalledWith(false);
  });
});

describe("templates", () => {
  it("matches by colour, name and number", () => {
    expect(matchTemplate("pick the yellow template")?.id).toBe("bakery");
    expect(matchTemplate("select Soft Beauty")?.id).toBe("rose");
    expect(matchTemplate("3rd template")?.id).toBe("studio");
    expect(matchTemplate("magenta template")?.id).toBe("pink_modern");
    expect(routeLocal("choose the second template")).toMatchObject({ kind: "ordinal", n: 2, noun: "template" });
    expect(TEMPLATE_TAGS).toHaveLength(10);
  });
  it("lists the gallery in the same order as the registry", async () => {
    const { readFileSync } = await import("node:fs");
    const ids = [...readFileSync("src/components/invoice/templates/registry.ts", "utf8").matchAll(/\{ id: "([^"]+)"/g)].map((m) => m[1]);
    expect(TEMPLATE_TAGS.map((t) => t.id)).toEqual(ids);
  });
  it("notices a card hidden inside the gallery", () => {
    const doc = mount(`<div id="g"><button id="c"></button></div>`);
    Object.defineProperties(doc.getElementById("g")!, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
    const card = doc.getElementById("c")!;
    expect(clippedByParent(card, { top: 500, bottom: 700 })).toBe(true);
    expect(clippedByParent(card, { top: 100, bottom: 140 })).toBe(false);
  });
  it("scrolls the open gallery, not the page", () => {
    const doc = mount(`<main><div data-voice-scroll id="g" style="overflow-y:auto"></div></main>`);
    const g = doc.getElementById("g")!;
    Object.defineProperties(g, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
    expect(findScrollTarget(doc)).toBe(g);
  });
});

describe("section panels and switches", () => {
  it("tags the two kinds differently even with the same words", () => {
    const scan = scanScreen(mount(EDITOR), all);
    const kinds = scan.items.filter((i) => /delivery/i.test(i.label)).map((i) => i.kind);
    expect(kinds.sort()).toEqual(["section_panel", "toggle_switch"]);
    expect(scan.items.find((i) => i.label === "Show bank details")?.kind).toBe("toggle_switch");
  });
  it("routes verbs to the right one", () => {
    expect(routeLocal("close Bank, UPI & Signature")).toEqual({ kind: "panel", panel: "payment", open: false });
    expect(routeLocal("open bank")).toEqual({ kind: "panel", panel: "payment", open: true });
    expect(routeLocal("hide the delivery section")).toEqual({ kind: "panel", panel: "ship", open: false });
    expect(routeLocal("turn on show bank details")).toEqual({ kind: "switch", name: "show bank details", on: true });
    expect(routeLocal("turn it off")).toEqual({ kind: "switch", name: null, on: false });
    const doc = mount(EDITOR);
    expect(panelPill("payment", doc, all)?.getAttribute("data-voice-kind")).toBe("section_panel");
    expect(lastOpenPanel(doc, all)?.getAttribute("data-voice-panel")).toBe("ship");
    expect(findSwitch(null, doc, all)?.getAttribute("data-voice-label")).toBe("Different delivery address switch");
    expect(findSwitch("bank details", doc, all)).toBe(doc.querySelector("#pay input"));
  });
  it("close it collapses the panel and leaves its switches alone", async () => {
    const doc = mount(EDITOR);
    const click = vi.fn();
    doc.querySelector('[data-voice-panel="ship"]')!.addEventListener("click", click);
    await new VoiceAgent(host).handle("close it");
    expect(click).toHaveBeenCalledOnce();
    expect([...doc.querySelectorAll<HTMLInputElement>("[role=switch]")].some((s) => s.checked)).toBe(false);
  });
});

describe("items", () => {
  it("fills the title, not the description, and keeps capitals", async () => {
    const doc = mount(EDITOR);
    const off = provideVoiceContext(() => ({ savedClients: [], items: [{ index: 0, name: "", qty: "1", rate: "" }] }));
    await new VoiceAgent(host).handle("add the title Photos Shooting");
    expect((doc.getElementById("line-0-name") as HTMLInputElement).value).toBe("Photos Shooting");
    expect((doc.getElementById("line-0-desc") as HTMLInputElement).value).toBe("");
    off();
  });
  it("clicks + Add item and exposes the project unit", async () => {
    const doc = mount(EDITOR);
    const click = vi.fn();
    doc.querySelector("[data-voice-add-item]")!.addEventListener("click", click);
    await new VoiceAgent(host).handle("add another item");
    expect(click).toHaveBeenCalledOnce();
    expect(scanScreen(doc, all).items.find((i) => i.label.includes("project"))?.options).toContain("project");
  });
});

describe("cursor coverage", () => {
  it("points at quantity, due date, switch and undo before acting", async () => {
    mount(EDITOR);
    const off = provideVoiceContext(() => ({ savedClients: [], items: [{ index: 0, name: "a", qty: "1", rate: "" }] }));
    const unsubscribe = subscribeVoiceActions(() => "done");
    const moved = vi.spyOn(cursor, "moveTo");
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(JSON.stringify(url.includes("intent") ? { actions: [{ type: "set_quantity", quantity: 3 }, { type: "set_due", days: 7 }] } : {})),
    );
    const agent = new VoiceAgent(host);
    await agent.handle("make it three due in a week");
    await agent.handle("undo");
    await agent.handle("turn on show bank details");
    expect(moved).toHaveBeenCalledTimes(4);
    off();
    unsubscribe();
    moved.mockRestore();
  });
});
