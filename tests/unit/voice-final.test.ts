import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientPills, pillClients } from "@/components/invoice/editor/client-pills";
import { VoiceAgent, type AgentHost } from "@/lib/voice/agent";
import { cursor } from "@/lib/voice/cursor-store";
import { parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { routeLocal } from "@/lib/voice/local-router";
import { configuredAttempts, resetCooldowns, runChain } from "@/lib/voice/providers";
import { Segmenter, SILENCE_END_MS } from "@/lib/voice/utterance";
import type { ClientRow } from "@/types/database";

const fetchSpy = vi.fn();

function mount(html: string, path = "/invoices/new") {
  const { window } = new JSDOM(html, { url: `http://app.test${path}` });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("KeyboardEvent", window.KeyboardEvent);
  vi.stubGlobal("navigator", { userActivation: { isActive: false } });
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  vi.stubGlobal("fetch", fetchSpy);
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 10, right: 110, width: 100, height: 40 }) as DOMRect;
  return window.document;
}
const host = (): AgentHost => ({ shell: vi.fn(() => "ok"), push: vi.fn(), thinking: vi.fn() });

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled(); // everything here is local unless a test clears the spy itself
  vi.unstubAllGlobals();
});

describe("provider cooldown", () => {
  beforeEach(resetCooldowns);
  const env = { GROQ_API_KEY: "g", NVIDIA_API_KEY: "n" };
  const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"actions":[]}' } }] }));
  const limited = () => new Response("{}", { status: 429, headers: { "retry-after": "30" } });
  afterEach(() => vi.useRealTimers());

  it("skips a limited model at once and moves to NVIDIA, logging only when it goes on the bench", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (urls.push(url), url.includes("groq") ? limited() : ok())));

    expect(await runChain(configuredAttempts(env), "x")).toMatchObject({ ok: true, provider: "nvidia" });
    expect(urls.filter((u) => u.includes("groq"))).toHaveLength(2); // both Groq models, once each
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toBe("[voice/intent] groq qwen/qwen3.8-27b rate-limited (429) — cooling down 30s, using Groq");
    expect(warn.mock.calls[1][0]).toContain("cooling down 30s, using NVIDIA");

    urls.length = 0;
    for (let i = 0; i < 3; i++) expect(await runChain(configuredAttempts(env), "x")).toMatchObject({ ok: true, provider: "nvidia" });
    expect(urls.every((u) => u.includes("nvidia"))).toBe(true); // no more Groq round trips
    expect(warn).toHaveBeenCalledTimes(2); // and no more log lines
    warn.mockRestore();
  });

  it("uses the 60 s default, and tries the provider again once the cooldown ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls: string[] = [];
    let groqLimited = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (calls.push(url), url.includes("groq") && groqLimited ? new Response("{}", { status: 429 }) : ok())));
    await runChain(configuredAttempts({ GROQ_API_KEY: "g", GROQ_MODEL: "openai/gpt-oss-20b", NVIDIA_API_KEY: "n" }), "x");
    expect(warn.mock.calls[0][0]).toContain("cooling down 60s");

    calls.length = 0;
    vi.setSystemTime(Date.now() + 59_000);
    await runChain(configuredAttempts({ GROQ_API_KEY: "g", GROQ_MODEL: "openai/gpt-oss-20b", NVIDIA_API_KEY: "n" }), "x");
    expect(calls.some((u) => u.includes("groq"))).toBe(false);

    groqLimited = false;
    calls.length = 0;
    vi.setSystemTime(Date.now() + 2_000);
    expect(await runChain(configuredAttempts({ GROQ_API_KEY: "g", GROQ_MODEL: "openai/gpt-oss-20b", NVIDIA_API_KEY: "n" }), "x")).toMatchObject({ provider: "groq" });
    warn.mockRestore();
  });

  it("reports the wait left when every provider is cooling down", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => limited()));
    await runChain(configuredAttempts({ GROQ_API_KEY: "g" }), "x");
    const again = await runChain(configuredAttempts({ GROQ_API_KEY: "g" }), "x");
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.failures.every((f) => f.status === 429 && f.retryAfter! <= 30)).toBe(true);
  });
});

describe("collapsed Bill to opens before it is used", () => {
  const BILL_TO = `<main><section id="bill-to"><button id="edit">Edit</button><div id="form"></div></section></main>`;
  function wire(doc: Document) {
    const edit = vi.fn();
    doc.getElementById("edit")!.addEventListener("click", () => {
      edit();
      doc.getElementById("form")!.innerHTML = `<input id="buyer-name" value="Acme"><select id="buyer-type"><option>Individual</option><option>GST-registered business</option><option>Unregistered business</option><option>Overseas</option></select>`;
    });
    return edit;
  }

  it("'change the client details' clicks Edit and waits for the next command", async () => {
    const doc = mount(BILL_TO);
    const edit = wire(doc);
    expect(routeLocal("change the client details")).toEqual({ kind: "clientDetails" });
    expect(routeLocal("edit client details")).toEqual({ kind: "clientDetails" });
    expect(routeLocal("edit client")).toEqual({ kind: "clientDetails" });
    const message = await new VoiceAgent(host()).handle("change the client details");
    expect(edit).toHaveBeenCalledOnce();
    expect(message).toBe("What client detail do you want to change?");
    expect(cursor.get().message).toBe(message);
    cursor.hide();
  }, 20000);

  it("'change client type' opens Bill to, targets the Client type dropdown and leaves the name alone", async () => {
    for (const phrase of ["change client type", "select client type", "client type"]) {
      const doc = mount(BILL_TO);
      const edit = wire(doc);
      expect(routeLocal(phrase)).toEqual({ kind: "field", field: "client_type", value: null });
      const agent = new VoiceAgent(host());
      const message = await agent.handle(phrase);
      expect(edit).toHaveBeenCalledOnce();
      expect(message).not.toMatch(/which client/i);
      expect(agent.isWaiting).toBe(true);
      expect(cursor.get().options).toEqual(["Individual", "GST-registered business", "Unregistered business", "Overseas"]);
      expect((doc.getElementById("buyer-name") as HTMLInputElement).value).toBe("Acme");
      agent.reset();
    }
  }, 30000);

  it("'change client type to overseas' chooses it", async () => {
    const doc = mount(BILL_TO);
    wire(doc);
    expect(routeLocal("change client type to overseas")).toEqual({ kind: "field", field: "client_type", value: "overseas" });
    await new VoiceAgent(host()).handle("change client type to overseas");
    expect((doc.getElementById("buyer-type") as HTMLSelectElement).value).toBe("Overseas");
    expect((doc.getElementById("buyer-name") as HTMLInputElement).value).toBe("Acme");
  }, 20000);

  it("never writes a label word into Client / company name", () => {
    const request = parseIntentRequest({ transcript: "change client type", elements: [{ id: "e1", kind: "input", label: "Client / company name" }] })!;
    for (const value of ["Type", "client type", "name", "Document type"]) {
      expect(sanitizeActions({ actions: [{ type: "fill", targetId: "e1", value }] }, request)).toEqual([]);
    }
    expect(sanitizeActions({ actions: [{ type: "fill", targetId: "e1", value: "Rahul" }] }, request)).toHaveLength(1);
    expect(routeLocal("change client type")).not.toMatchObject({ kind: "clientName" });
    expect(routeLocal("set client name to type")).toBeNull();
  });

  it("opens a collapsed section before the brain looks for a control inside it", async () => {
    const doc = mount(
      `<main><button data-voice-panel="payment" data-voice-label="Bank, UPI & Signature" aria-expanded="false" id="pill">Bank</button><div id="body"></div></main>`,
    );
    doc.getElementById("pill")!.addEventListener("click", () => {
      doc.getElementById("pill")!.setAttribute("aria-expanded", "true");
      doc.getElementById("body")!.innerHTML = `<label><span><span>Show bank details</span></span><input type="checkbox" role="switch"></label>`;
    });
    fetchSpy.mockResolvedValueOnce(Response.json({ fallback: true }));
    await new VoiceAgent(host()).handle("turn on show bank details");
    expect(doc.getElementById("pill")!.getAttribute("aria-expanded")).toBe("true");
    expect(fetchSpy).toHaveBeenCalledOnce(); // the brain was asked only after the section opened
    fetchSpy.mockClear();
  }, 20000);
});

describe("relative toggles", () => {
  const SWITCHES = `<main>
    <label><span><span>Show email on invoice</span></span><input type="checkbox" role="switch" id="a"></label>
    <label><span><span>Send overdue reminders</span></span><input type="checkbox" role="switch" id="b" checked></label>
    <label><span><span>Show phone number</span></span><input type="checkbox" role="switch" id="c"></label>
    <button>Save changes</button></main>`;
  const checked = (doc: Document) => ["a", "b", "c"].map((id) => (doc.getElementById(id) as HTMLInputElement).checked);

  it("turn off the toggle below flips the next switch, never the same one again", async () => {
    const doc = mount(SWITCHES);
    const save = vi.fn();
    doc.querySelector("button")!.addEventListener("click", save);
    const agent = new VoiceAgent(host());
    await agent.handle("turn on show email on invoice");
    expect(checked(doc)).toEqual([true, true, false]);
    await agent.handle("turn off the toggle below");
    expect(checked(doc)).toEqual([true, false, false]); // Send overdue reminders, not Show email again
    await agent.handle("the toggle above");
    expect(checked(doc)).toEqual([false, false, false]); // flipped the one above Send overdue reminders
    expect(save).not.toHaveBeenCalled(); // voice edits never press Save
  }, 30000);

  it("understands the phrasings and asks first when there is nothing to be below", async () => {
    expect(routeLocal("turn off the toggle below")).toEqual({ kind: "relSwitch", dir: 1, on: false });
    expect(routeLocal("turn on the one below")).toEqual({ kind: "relSwitch", dir: 1, on: true });
    expect(routeLocal("next toggle")).toEqual({ kind: "relSwitch", dir: 1, on: null });
    expect(routeLocal("below toggle")).toEqual({ kind: "relSwitch", dir: 1, on: null });
    expect(routeLocal("the toggle above")).toEqual({ kind: "relSwitch", dir: -1, on: null });
    mount(SWITCHES);
    expect(await new VoiceAgent(host()).handle("turn off the toggle below")).toContain("Which toggle?");
  });
});

describe("only an explicit 'save' presses Save", () => {
  const request = (transcript: string) => parseIntentRequest({ transcript, elements: [{ id: "e1", kind: "button", label: "Save changes" }] })!;
  it("drops a Save click the person did not ask for", () => {
    const click = { type: "click", targetId: "e1" };
    expect(sanitizeActions({ actions: [click] }, request("turn on show email on invoice"))).toEqual([]);
    expect(sanitizeActions({ actions: [click] }, request("change client type"))).toEqual([]);
    expect(sanitizeActions({ actions: [click] }, request("save"))).toHaveLength(1);
    expect(sanitizeActions({ actions: [click] }, request("save changes"))).toHaveLength(1);
  });
});

describe("one second of quiet ends an utterance", () => {
  it("is 1000 ms, so a short pause does not cut a command in half", () => {
    expect(SILENCE_END_MS).toBe(1000);
    const out: Float32Array[] = [];
    const seg = new Segmenter(48000, (s) => out.push(s));
    const block = (v: number) => new Float32Array(4800).fill(v); // 100 ms
    for (let i = 0; i < 20; i++) seg.push(block(0));
    for (let i = 0; i < 5; i++) seg.push(block(0.2));
    for (let i = 0; i < 9; i++) seg.push(block(0)); // 900 ms: still the same sentence
    expect(out).toHaveLength(0);
    seg.push(block(0.2));
    for (let i = 0; i < 10; i++) seg.push(block(0));
    expect(out).toHaveLength(1);
  });
});

const client = (id: string, name: string, city = "Mumbai") => ({ id, name, city }) as ClientRow;
const CLIENTS = ["Pragya", "Acme", "Famefusion", "Gunj Media", "Beta Co", "Zed Ltd", "Omega", "Delta"].map((n, i) => client(`c${i}`, n));
const html = (clients: ClientRow[], activeId: string | null) => renderToStaticMarkup(createElement(ClientPills, { clients, activeId, onPick: () => {}, onNew: () => {} }));

describe("quick-select client pills", () => {
  it("shows up to six, in a row, with the count on All clients when there are more", () => {
    const markup = html(CLIENTS, null);
    expect(markup.match(/data-voice-client-pill=/g)).toHaveLength(6);
    expect(markup).toContain("All clients (8)");
    expect(markup).toContain('data-voice-label="Client Pragya"');
    expect(markup).toContain("data-voice-all-clients");
  });
  it("keeps every pill after a choice and highlights only the active client", () => {
    const before = html(CLIENTS, null);
    const after = html(CLIENTS, "c1");
    expect(after.match(/data-voice-client-pill=/g)).toHaveLength(6);
    expect(after.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(before.match(/aria-pressed="true"/g)).toBeNull();
    expect(after).toMatch(/aria-pressed="true"[^>]*data-voice-client-name="Acme"|data-voice-client-name="Acme"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-voice-label="Client Acme"/);
  });
  it("never hides the active client, even from beyond the first six", () => {
    const shown = pillClients(CLIENTS, "c7");
    expect(shown).toHaveLength(6);
    expect(shown[0].name).toBe("Delta");
    expect(html(CLIENTS, "c7")).toContain('data-voice-client-name="Delta"');
  });
  it("with few clients there is no count, and with none there is no row", () => {
    const few = html(CLIENTS.slice(0, 3), null);
    expect(few.match(/data-voice-client-pill=/g)).toHaveLength(3);
    expect(few).toContain("All clients");
    expect(few).not.toContain("All clients (");
    expect(html([], null)).toBe("");
  });

  const ROW = `<main><div data-voice-clients-row>
    <button data-voice-client-pill="c0" data-voice-client-name="Pragya">Pragya</button>
    <button data-voice-client-pill="c1" data-voice-client-name="Acme Traders">Acme Traders</button>
    <button data-voice-all-clients>All clients (8)</button></div></main>`;
  it("a spoken name clicks its pill locally, with no AI call", async () => {
    const doc = mount(ROW);
    const clicked = vi.fn();
    doc.querySelectorAll("[data-voice-client-pill]").forEach((b) => b.addEventListener("click", () => clicked(b.getAttribute("data-voice-client-name"))));
    for (const phrase of ["Pragya", "select Pragya", "the Pragya client", "choose client pragya"]) await new VoiceAgent(host()).handle(phrase);
    await new VoiceAgent(host()).handle("acme");
    expect(clicked.mock.calls).toEqual([["Pragya"], ["Pragya"], ["Pragya"], ["Pragya"], ["Acme Traders"]]);
  }, 30000);
  it("'all clients' opens the list", async () => {
    const doc = mount(ROW);
    const all = vi.fn();
    doc.querySelector("[data-voice-all-clients]")!.addEventListener("click", all);
    for (const phrase of ["all clients", "show all clients"]) {
      expect(routeLocal(phrase)).toEqual({ kind: "allClients" });
      await new VoiceAgent(host()).handle(phrase);
    }
    expect(all).toHaveBeenCalledTimes(2);
  }, 20000);
});
