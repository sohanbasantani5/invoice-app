import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { limitMessage, VoiceAgent, type AgentHost } from "@/lib/voice/agent";
import { cursor } from "@/lib/voice/cursor-store";
import { routeLocal } from "@/lib/voice/local-router";
import { subscribeVoiceActions } from "@/lib/voice/voice-bus";

const DASHBOARD = `<main><ul>
  <li data-voice-row="INV/2026-27/007"><a data-voice-row-action="open" href="#a">Acme</a></li>
  <li data-voice-row="INV/2026-27/006"><a data-voice-row-action="open" href="#b">Beta</a></li>
</ul></main>`;

function mount(html: string, path = "/dashboard") {
  const { window } = new JSDOM(html, { url: `http://app.test${path}` });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 10, right: 110, width: 100, height: 40 }) as DOMRect;
  return window.document;
}

const setup = (path?: string) => {
  const doc = mount(DASHBOARD, path);
  const latest = vi.fn();
  doc.querySelector("a")!.addEventListener("click", (e) => {
    e.preventDefault();
    latest();
  });
  const shell = vi.fn(() => "ok");
  const host: AgentHost = { shell, push: vi.fn(), thinking: vi.fn() };
  return { agent: new VoiceAgent(host), shell, latest, host };
};

const fetchSpy = vi.fn();
vi.stubGlobal("fetch", fetchSpy);
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled(); // none of these may spend a request
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", fetchSpy);
});

describe("dashboard 'open invoice'", () => {
  it("asks instead of opening, and shows the latest number", async () => {
    for (const phrase of ["open invoice", "open the invoice", "the invoice"]) {
      const { agent, shell, latest } = setup();
      await agent.handle(phrase);
      expect(agent.isWaiting).toBe(true);
      expect(cursor.get().options).toEqual(["Invoices section", "Latest invoice INV/2026-27/007"]);
      expect(shell).not.toHaveBeenCalled();
      expect(latest).not.toHaveBeenCalled();
      agent.reset();
    }
  });
  it("first / 1 / section open the list", async () => {
    for (const reply of ["first", "1", "invoices", "section"]) {
      const { agent, shell, latest } = setup();
      await agent.handle("open invoice");
      await agent.handle(reply);
      expect(shell).toHaveBeenCalledWith({ type: "navigate", path: "/invoices" });
      expect(latest).not.toHaveBeenCalled();
      expect(agent.isWaiting).toBe(false);
    }
  });
  it("second / 2 / latest / last open the latest invoice", async () => {
    for (const reply of ["second", "2", "latest", "last"]) {
      const { agent, latest } = setup();
      await agent.handle("open invoice");
      await agent.handle(reply);
      expect(latest).toHaveBeenCalledOnce();
      expect(cursor.get().options).toEqual([]);
    }
  });
  it("skips the question when the latest or last invoice is named", async () => {
    for (const phrase of ["open the latest invoice", "open the last invoice"]) {
      const { agent, latest } = setup();
      await agent.handle(phrase);
      expect(latest).toHaveBeenCalledOnce();
      expect(agent.isWaiting).toBe(false);
    }
  });
  it("goes straight to the list on other screens", async () => {
    const { agent, shell } = setup("/clients");
    await agent.handle("open invoice");
    expect(shell).toHaveBeenCalledWith({ type: "navigate", path: "/invoices" });
  });
});

describe("due date presets", () => {
  it("are understood locally", () => {
    for (const [s, days] of [["on receipt", 0], ["7 days", 7], ["15 days", 15], ["30 days", 30], ["change duration to 15 days", 15], ["set due date to on receipt", 0]] as const) {
      expect(routeLocal(s)).toEqual({ kind: "actions", actions: [{ type: "set_due", days }] });
    }
    expect(routeLocal("change duration")).toEqual({ kind: "duration" });
  });
  it("change duration offers the four presets and applies the pick", async () => {
    mount(`<main><input id="due_date" type="date"></main>`, "/invoices/new");
    const applied = vi.fn(() => "ok");
    const off = subscribeVoiceActions(applied);
    const agent = new VoiceAgent({ shell: () => "", push: () => {}, thinking: () => {} });
    await agent.handle("change duration");
    expect(cursor.get().options).toEqual(["On receipt", "7 days", "15 days", "30 days"]);
    await agent.handle("third");
    expect(applied).toHaveBeenCalledWith({ type: "set_due", days: 15 });
    await agent.handle("7 days");
    expect(applied).toHaveBeenLastCalledWith({ type: "set_due", days: 7 });
    off();
  });
});

describe("rate limit message", () => {
  it("names the source and the wait", () => {
    expect(limitMessage({ source: "groq", retryAfter: 7.2 })).toBe("Groq limit reached — wait 8s");
    expect(limitMessage({ source: "groq", retryAfter: 3600 })).toBe("Groq limit reached — wait 60 min");
    expect(limitMessage({ source: "groq" })).toBe("Groq limit reached — try again shortly");
    expect(limitMessage({ source: "cerebras" })).toContain("Cerebras limit");
    expect(limitMessage({})).toContain("not the voice brain");
  });
});
