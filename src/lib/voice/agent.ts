/** Decides what one utterance does: waiting-mode pick, instant local command, or the intent brain. */
import { parseCommand, type ShellVoiceAction, type VoiceAction } from "./command-parser";
import { cursor } from "./cursor-store";
import { avatarName } from "@/lib/profile/avatar-looks";
import { matchAvatar } from "./avatar-match";
import { BILL_TO_EXPAND_EVENT } from "./section-events";
import { FIELDS, type SectionId } from "./fields";
import { matchOption } from "./option-match";
import { nameSimilarity } from "./editor-actions";
import { scrollableLayer, scrollPage } from "./scroll";
import { ordinalOf } from "./ordinals";
import { cancelWaiting, executeDomAction, findSaveButton, openOptions, pickWaiting, pointAt, setNativeValue, type Waiting } from "./dom-executor";
import { labelOf, topDialog } from "./screen-scanner";
import { pickTargetLine } from "./editor-actions";
import { isDomAction, isFastPath, type AgentAction } from "./intent";
import { routeLocal, type LocalCommand } from "./local-router";
import { plain } from "./ordinals";
import { isCancel } from "./option-match";
import { scanScreen, type ScreenScan } from "./screen-scanner";
import * as targets from "./targets";
import { TEMPLATE_TAGS, templateLabel } from "./template-tags";
import { emitVoiceAction, readVoiceContext } from "./voice-bus";

export const NOT_UNDERSTOOD = "Sorry, I didn't get that. Try saying it again";

const PROVIDERS: Record<string, string> = { gemini: "Gemini", cloudflare: "Cloudflare", nvidia: "NVIDIA", cerebras: "Cerebras", groq: "Groq", openrouter: "OpenRouter" };
const providerName = (id: string) => PROVIDERS[id] ?? id;

/** Says where a 429 came from, so a provider quota is never mistaken for something else. */
export function limitMessage({ source, retryAfter }: { source?: string; retryAfter?: number }): string {
  const who = source && PROVIDERS[source] ? `${PROVIDERS[source]} limit reached` : "Server limit reached (not the voice brain)";
  if (!retryAfter) return `${who} — try again shortly`;
  const s = Math.ceil(retryAfter);
  return `${who} — wait ${s > 120 ? `${Math.ceil(s / 60)} min` : `${s}s`}`;
}

/** Actions safe to take from the local parser when the brain is failing. */
const HARMLESS = new Set(["navigate", "scroll", "theme", "sidebar", "save", "undo", "redo"]);

type Brain = { kind: "ok"; actions: AgentAction[]; then?: string } | { kind: "local" } | { kind: "failed"; message?: string };

export type AgentHost = {
  /** Shell actions (navigation, scroll, theme, sidebar); returns the badge text. */
  shell: (action: ShellVoiceAction) => string;
  push: (path: string) => void;
  thinking: () => void;
  /** Waiting for a choice started or ended (also when the user picks with the mouse). */
  waiting?: (on: boolean) => void;
  /** Say a short sentence aloud (the microphone is paused meanwhile). Returns false when not possible. */
  speak?: (text: string) => boolean | void;
};

export type Choice = { label: string; said: RegExp | ((said: string) => boolean); run: () => Promise<string> | string };

/** Dropdowns longer than this are too long to read out on the small card. */
export const LONG_LIST = 8;
const MORE_OPTIONS = /^(?:show )?(?:me )?(?:more|all)(?: the)?(?: options)?$/;
const TOO_MANY = "There are too many options here. Please select one yourself, or say the name.";

/** Wait (bounded, only while one command runs) for something to appear on screen. */
async function waitFor<T>(find: () => T | null, ms: number): Promise<T | null> {
  for (let t = 0; t <= ms; t += 100) {
    const hit = find();
    if (hit) return hit;
    await sleep(100);
  }
  return null;
}

const optionCount = (w: Waiting) => (w.trigger.tagName === "SELECT" ? (w.trigger as HTMLSelectElement).options.length : openOptions().length);

const DUE_CHOICES: [string, number, RegExp][] = [
  ["On receipt", 0, /receipt|^(first|1|1st|pehla)$/],
  ["7 days", 7, /\b(7|seven)\b|^(second|2|2nd|doosra)$/],
  ["15 days", 15, /\b(15|fifteen)\b|^(third|3|3rd|teesra)$/],
  ["30 days", 30, /\b(30|thirty)\b|^(fourth|4|4th|last)$/],
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function askBrain(transcript: string, scan: ScreenScan): Promise<Brain> {
  try {
    const { savedClients, items } = readVoiceContext();
    const res = await fetch("/api/voice/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, route: window.location.pathname + window.location.search, elements: scan.items, savedClients, items }),
      signal: AbortSignal.timeout(26000),
    });
    if (res.status === 429) {
      const limit = (await res.json().catch(() => ({}))) as { source?: string; retryAfter?: number };
      return { kind: "failed", message: limitMessage(limit) };
    }
    if (!res.ok) {
      const { tried } = (await res.json().catch(() => ({}))) as { tried?: string[] };
      return { kind: "failed", message: tried?.length ? `The voice brain didn't answer (${tried.map(providerName).join(", ")}). Try again` : undefined };
    }
    const data = (await res.json()) as { fallback?: boolean; actions?: AgentAction[]; then?: string };
    if (data.fallback) return { kind: "local" }; // no API key configured
    return data.actions?.length || data.then ? { kind: "ok", actions: data.actions ?? [], then: data.then } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/** Resolve once the new route is rendered (bounded; runs only during a chained command). */
async function routeReady(path: string) {
  for (let i = 0; i < 60; i++) {
    const here = window.location.pathname + window.location.search;
    if (here === path && !document.querySelector('main [role="status"][aria-label="Loading"]')) break;
    await sleep(100);
  }
  await sleep(300);
}

/** Words that point into a section which may be collapsed. */
const SECTION_HINTS: { id: "bill-to" | "tax" | "payment" | "notes" | "ship"; words: RegExp }[] = [
  { id: "bill-to", words: /client (type|details?|email|phone)|contact person|gstin|\bpan\b|\baddress\b|\bcity\b|pin ?code|\bstate\b|\bcountry\b/ },
  { id: "tax", words: /place of supply|round ?off|reverse charge|\breference\b|\btds\b|\bcgst\b|\bigst\b/ },
  { id: "payment", words: /\bbank\b|\bupi\b|signature/ },
  { id: "notes", words: /\bnotes?\b|\bterms\b/ },
  { id: "ship", words: /deliver|shipping|ship to/ },
];

export class VoiceAgent {
  private waiting: Waiting | null = null;
  private edited: HTMLElement | null = null;
  private unwatch: (() => void) | null = null;
  /** A two-to-four way question of our own (no dropdown behind it). */
  private choices: Choice[] | null = null;
  /** Whether a dialog was open when the question was asked: opening or closing one makes it stale. */
  private askedUnderDialog = false;
  private lastScrollAt = 0;
  /** The toggle voice touched last, so "the one below" has something to be below. */
  private lastSwitch: HTMLElement | null = null;

  constructor(private readonly host: AgentHost) {}

  /** Remember which form the user last typed in, so "save" means that one. */
  noteEdit(target: EventTarget | null) {
    const el = target as HTMLElement | null;
    if (el?.closest?.("form")) this.edited = el;
  }

  reset() {
    if (this.waiting) cancelWaiting(this.waiting);
    this.endWaiting();
    cursor.hide();
  }

  get isWaiting() {
    return !!this.waiting || !!this.choices;
  }

  private startWaiting(waiting: Waiting) {
    this.endWaiting();
    this.waiting = waiting;
    this.askedUnderDialog = !!topDialog();
    this.watch(waiting.trigger.ownerDocument);
  }

  private ask(title: string, choices: Choice[]): string {
    this.endWaiting();
    this.choices = choices;
    this.askedUnderDialog = !!topDialog();
    cursor.wait(title, choices.map((c) => c.label));
    this.watch(document);
    return title;
  }

  private watch(doc: Document) {
    // Choosing with the mouse (or clicking elsewhere) must clear the card too.
    const done = (e: Event) => {
      // The mic buttons are not a choice.
      if ((e.target as Element | null)?.closest?.("[data-voice-assistant]")) return;
      this.endWaiting();
      cursor.hide();
    };
    doc.addEventListener("change", done, true);
    doc.addEventListener("pointerdown", done, true);
    this.unwatch = () => {
      doc.removeEventListener("change", done, true);
      doc.removeEventListener("pointerdown", done, true);
    };
    this.host.waiting?.(true);
  }

  private endWaiting() {
    this.unwatch?.();
    this.unwatch = null;
    if (!this.waiting && !this.choices) return;
    this.waiting = null;
    this.choices = null;
    this.host.waiting?.(false);
  }

  /** Quick preview and similar dialogs: Download, Edit and Close act on the dialog, never on the page behind it. */
  private async dialogCommand(spoken: string): Promise<string | null> {
    if (!topDialog()) return null;
    const s = plain(spoken);
    const press = async (match: RegExp, message: string) => {
      const button = targets.dialogButton(match);
      return button ? this.click(button, message) : null;
    };
    if (/^(download( the)?( pdf)?|download it)$/.test(s)) return press(/download pdf/i, "Downloading the PDF");
    if (/^(edit|edit it|edit invoice|edit the invoice)$/.test(s)) return press(/edit invoice/i, "Opening the editor");
    if (/^(close|close it|close this|close preview|cancel|band karo)$/.test(s)) return press(/^close/i, "Closing");
    return null;
  }

  async handle(spoken: string, depth = 0): Promise<string> {
    // A dialog opening or closing makes any open question stale.
    if ((this.waiting || this.choices) && !!topDialog() !== this.askedUnderDialog) this.reset();
    const inDialog = await this.dialogCommand(spoken);
    if (inDialog !== null) return inDialog;

    if (this.choices) {
      if (isCancel(spoken)) {
        this.reset();
        return "Closed";
      }
      const said = plain(spoken);
      const choice = said.split(" ").length <= 5 && !/\bnew\b/.test(said) ? this.choices.find((c) => (typeof c.said === "function" ? c.said(said) : c.said.test(said))) : undefined;
      if (choice) {
        this.endWaiting();
        cursor.hide();
        return choice.run();
      }
      // Another clear command drops the question; anything else is asked again without using the brain.
      if (!routeLocal(spoken) && !isFastPath(spoken)) return "Say the number of your choice, or “cancel”";
      this.reset();
    }

    if (this.waiting) {
      if (isCancel(spoken)) {
        this.reset();
        return "Closed";
      }
      const waiting = this.waiting;
      if (MORE_OPTIONS.test(plain(spoken))) return this.showMoreOptions(waiting);
      // Stop watching first: our own selection fires "change" too.
      this.unwatch?.();
      const picked = await pickWaiting(waiting, spoken);
      if (picked) {
        this.endWaiting();
        this.edited = picked.edited ?? this.edited;
        cursor.done(picked.message);
        return this.withHint(picked.message);
      }
      if (!routeLocal(spoken) && !isFastPath(spoken)) {
        this.startWaiting(waiting);
        return "Which one? Say its name or number";
      }
      this.reset();
    }

    const command = routeLocal(spoken);
    if (command) {
      const message = await this.local(command);
      if (message !== null) return message;
    }
    if (isFastPath(spoken)) return this.run(parseCommand(spoken), null);

    const named = await this.pillFor(spoken);
    if (named !== null) return named;
    await this.expandFor(spoken);

    const scan = scanScreen();
    this.host.thinking();
    const brain = await askBrain(spoken, scan);
    if (brain.kind === "local") return this.run(parseCommand(spoken), null);
    if (brain.kind === "failed") {
      const safe = parseCommand(spoken).filter((a) => HARMLESS.has(a.type));
      return safe.length ? this.run(safe, null) : (brain.message ?? NOT_UNDERSTOOD);
    }
    let message = await this.run(brain.actions, scan);
    if (brain.then && depth === 0) {
      const nav = brain.actions.find((a) => a.type === "navigate");
      if (nav?.type === "navigate") await routeReady(nav.path);
      message = await this.handle(brain.then, 1);
    }
    return message || NOT_UNDERSTOOD;
  }

  /** A long list does not fit on the small card: bring the real dropdown into view and say so. */
  private async showMoreOptions(waiting: Waiting): Promise<string> {
    const count = optionCount(waiting);
    if (count <= LONG_LIST) return "That's the whole list. Say a name or its number";
    const { trigger } = waiting;
    const label = labelOf(trigger).toLowerCase();
    const noun = /state|place of supply/.test(label) ? "state" : label || "option";
    const message = `${count} options here — please pick one yourself, or say the ${noun} name`;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    trigger.scrollIntoView?.({ block: "center", behavior: reduce ? "auto" : "smooth" });
    await sleep(reduce ? 0 : 320);
    trigger.focus();
    // Chrome may refuse to open it after a voice turn; the focus ring and the message still point at it.
    try {
      (trigger as HTMLSelectElement).showPicker?.();
    } catch {
      /* needs a click or key press: the user can do that now */
    }
    cursor.moveTo(trigger.getBoundingClientRect(), message);
    this.host.speak?.(TOO_MANY);
    return message;
  }

  /** Open a collapsed section (Bill to, or one of the pills under the items) so its controls can be used. */
  private async reveal(section: SectionId | "payment" | "notes" | "ship", ready: string): Promise<HTMLElement | null> {
    const there = () => targets.find(ready);
    if (there()) return there();
    if (section === "bill-to") {
      const edit = targets.findAll("#bill-to button").find((b) => /^edit$/i.test((b.textContent ?? "").trim()));
      if (edit) await this.click(edit, "Opening client details");
      else document.dispatchEvent(new Event(BILL_TO_EXPAND_EVENT));
    } else {
      const pill = targets.panelPill(section);
      if (!pill) return null;
      if (pill.getAttribute("aria-expanded") !== "true") await this.click(pill, `Opening ${pill.getAttribute("data-voice-label") ?? "section"}`);
    }
    return waitFor(there, 2000);
  }

  /** Before the brain looks at the screen: open any collapsed section the sentence is about. */
  private async expandFor(spoken: string) {
    const s = plain(spoken);
    for (const hint of SECTION_HINTS) {
      if (!hint.words.test(s)) continue;
      if (hint.id === "bill-to") {
        if (document.getElementById("bill-to") && !targets.find("#buyer-name")) await this.reveal("bill-to", "#buyer-name");
      } else if (targets.panelPill(hint.id)?.getAttribute("aria-expanded") === "false") {
        await this.reveal(hint.id, `[data-voice-panel="${hint.id}"][aria-expanded="true"]`);
        await sleep(350); // the panel slides open
      }
    }
  }

  /** A client named on its own ("Pragya", "select Pragya", "the Pragya client"): zero AI. */
  private async pillFor(spoken: string): Promise<string | null> {
    const scope = (topDialog() ?? document) as Document | HTMLElement;
    const pills = [...scope.querySelectorAll<HTMLElement>("[data-voice-client-pill]")].filter((el) => !!el.getAttribute("data-voice-client-name"));
    if (!pills.length) return null;
    const said = plain(spoken).replace(/\b(select|choose|pick|use|the|client|customer|party|for|bill to|ko|chuno|wala|please)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!said || said.split(" ").length > 4) return null;
    const names = pills.map((p) => p.getAttribute("data-voice-client-name") ?? "");
    const norm = (n: string) => plain(n);
    let hit = names.flatMap((n, i) => (norm(n) === said ? [i] : []));
    if (hit.length !== 1) hit = names.flatMap((n, i) => (said.length >= 3 && (norm(n).startsWith(said) || norm(n).split(" ").includes(said)) ? [i] : []));
    if (hit.length !== 1) {
      const scored = names.map((n, i) => ({ i, s: nameSimilarity(said, n) })).sort((a, b) => b.s - a.s);
      if (scored[0].s >= 0.85 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)) hit = [scored[0].i];
    }
    if (hit.length !== 1) return null;
    return this.click(pills[hit[0]], `Choosing ${names[hit[0]]}`);
  }

  private async click(el: HTMLElement, message: string) {
    await pointAt(el, message);
    el.click();
    cursor.done(message);
    return message;
  }

  private row(): number {
    const { items, activeIndex = -1 } = readVoiceContext();
    return pickTargetLine(items, activeIndex);
  }

  /** Returns null when this screen can't do it, so the intent brain gets a turn. */
  private async local(c: LocalCommand): Promise<string | null> {
    switch (c.kind) {
      case "actions":
        // On the invoice list "download PDF" means the newest invoice's preview.
        if (c.actions[0]?.type === "download" && window.location.pathname === "/invoices" && !topDialog()) return this.local({ kind: "rowDownload", position: 1, ref: null });
        return this.run(c.actions, null);
      case "clientDetails": {
        const input = await this.reveal("bill-to", "#buyer-name");
        if (!input) return null;
        const message = "What client detail do you want to change?";
        cursor.hold(message);
        return message;
      }
      case "allClients": {
        const button = targets.find("[data-voice-all-clients]");
        return button ? this.click(button, "Opening all clients") : this.local({ kind: "clientPicker" });
      }
      case "field": {
        const def = FIELDS.find((f) => f.key === c.field)!;
        const row = Math.max(this.row(), 0);
        // Fields in a collapsed section open it first; the rest are always on screen.
        const found = def.section ? await this.reveal(def.section, def.selector(row)) : targets.find(def.selector(row));
        if (!found) return null;
        if (def.kind === "input") {
          await pointAt(found, `Opening ${def.label}`);
          found.focus();
          cursor.done(def.label);
          return `${def.label}: say what to put here`;
        }
        if (c.value) {
          const texts = found.tagName === "SELECT" ? [...(found as HTMLSelectElement).options].map((o) => (o.textContent ?? "").trim()) : [];
          if (found.tagName !== "SELECT" || matchOption(c.value, texts) >= 0) {
            const out = await executeDomAction({ type: "select", targetId: "", optionText: c.value }, found);
            this.edited = out.edited ?? this.edited;
            cursor.done(out.message);
            return out.message;
          }
        }
        const out = await executeDomAction({ type: "click", targetId: "", waitForNext: true }, found);
        if (out.waiting) this.startWaiting(out.waiting);
        return out.message;
      }
      case "relSwitch": {
        const all = targets.findAll('input[role="switch"], [data-voice-kind="toggle_switch"]');
        const base = this.lastSwitch?.isConnected ? this.lastSwitch : null;
        const at = base ? all.indexOf(base) : -1;
        if (at < 0) return "Which toggle? Turn one on or off first, then say “the one below”";
        const next = all[at + c.dir];
        if (!next) return c.dir > 0 ? "There's no toggle below that one" : "There's no toggle above that one";
        const out = await executeDomAction({ type: "toggle", targetId: "", state: c.on === null ? "flip" : c.on ? "on" : "off" }, next);
        this.lastSwitch = next;
        this.edited = next;
        cursor.done(out.message);
        return out.message;
      }
      case "scrollMore": {
        const open = scrollableLayer();
        if (!open && Date.now() - this.lastScrollAt > 15000) return "More of what? Say “scroll down” to move the page";
        scrollPage(c.dir, 400);
        this.lastScrollAt = Date.now();
        cursor.scroll(c.dir);
        return c.dir === "down" ? "Scrolling down a bit more" : "Scrolling up a bit more";
      }
      case "clientName": {
        const message = await this.run([{ type: "set_client", name: c.value, custom: true }], null);
        // Leave the saved-client suggestions closed: the typed name is what was meant.
        (targets.find("#buyer-name") as HTMLElement | null)?.blur();
        return message;
      }
      case "clientPicker": {
        const names = readVoiceContext().savedClients;
        if (!names.length) return "You don't have saved clients yet. Say “write customer name” and then the name";
        return this.ask(
          "Which client?",
          names.map((name, i) => ({
            label: name,
            said: (said: string) =>
              ordinalOf(said) === i + 1 || said === String(i + 1) || (said.length >= 3 && name.toLowerCase().includes(said)) || nameSimilarity(said, name) >= 0.75,
            run: () => this.run([{ type: "set_client", name }], null),
          })),
        );
      }
      case "avatar": {
        const buttons = targets.findAll("[data-voice-avatar]");
        if (!buttons.length) return c.bare ? null : "Open Settings, then Profile, to choose an avatar";
        const m = matchAvatar(c.query);
        if (m.kind === "one") return this.click(buttons[m.index] ?? buttons[0], `Choosing ${avatarName(m.index)}`);
        if (m.kind === "many") {
          return this.ask(
            "Which avatar?",
            m.indexes.map((index, n) => ({
              label: avatarName(index),
              said: (said: string) => ordinalOf(said) === n + 1 || said === String(n + 1) || matchAvatar(said).kind === "one" && (matchAvatar(said) as { index: number }).index === index,
              run: () => this.click(buttons[index], `Choosing ${avatarName(index)}`),
            })),
          );
        }
        return c.bare ? null : "Which avatar? Say a number from 1 to 12, or a colour";
      }
      case "upload": {
        const button = targets.find(`[data-voice-upload="${c.what}"]`);
        if (!button) return null;
        await pointAt(button, `Choosing your ${c.what} file`);
        const input = targets.find(`input[type="file"][data-voice-upload-input="${c.what}"]`, document, () => true) as HTMLInputElement | null;
        const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
        if (input && active) {
          try {
            if (input.showPicker) input.showPicker();
            else input.click();
            return `Choose your ${c.what} file`;
          } catch {
            /* the browser wants a real click */
          }
        }
        // Browsers only open the file picker after a real click, so point at the button instead.
        const message = `Click here to choose your ${c.what} file`;
        cursor.hold(message);
        return message;
      }
      case "rowDownload": {
        const row = targets.findRow(c.position, c.ref);
        const view = row && targets.rowButton(row, "view");
        if (!row || !view) return null;
        const number = row.getAttribute("data-voice-row") ?? "the invoice";
        await this.click(view, `Opening ${number}`);
        const button = await waitFor(() => targets.dialogButton(/download pdf/i), 8000);
        return button ? this.click(button, `Downloading ${number}`) : "The preview didn't open. Try again";
      }
      case "cancel":
      case "close": {
        const popover = targets.openPopover();
        if (popover) {
          const on = popover.contains(document.activeElement) ? (document.activeElement as HTMLElement) : popover;
          on.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          cursor.hide();
          return "Closed";
        }
        const panel = targets.lastOpenPanel();
        if (panel) return this.click(panel, `Closing ${panel.getAttribute("data-voice-label") ?? "section"}`);
        return "Nothing is open right now";
      }
      case "panel": {
        const pill = targets.panelPill(c.panel);
        if (!pill) return null;
        const name = pill.getAttribute("data-voice-label") ?? "section";
        if ((pill.getAttribute("aria-expanded") === "true") === c.open) {
          await pointAt(pill, name);
          cursor.done(`Already ${c.open ? "open" : "closed"}`);
          return `${name} is already ${c.open ? "open" : "closed"}`;
        }
        return this.click(pill, `${c.open ? "Opening" : "Closing"} ${name}`);
      }
      case "switch": {
        const el = targets.findSwitch(c.name);
        if (!el) return null;
        const out = await executeDomAction({ type: "toggle", targetId: "", state: c.on ? "on" : "off" }, el);
        this.edited = el;
        this.lastSwitch = el;
        cursor.done(out.message);
        return this.withHint(out.message);
      }
      case "addItem": {
        const button = targets.find("[data-voice-add-item]");
        return button ? this.click(button, "Adding a new item") : null;
      }
      case "title": {
        const { items } = readVoiceContext();
        const row = c.row === -1 ? items.length - 1 : c.row !== null ? c.row - 1 : this.row();
        const input = targets.find(`#line-${row}-name`) as HTMLInputElement | null;
        if (!input) return null;
        await pointAt(input, `Naming item ${row + 1}`);
        setNativeValue(input, c.value);
        cursor.done(`Item ${row + 1}: ${c.value}`);
        return `Item ${row + 1} is now “${c.value}”`;
      }
      case "ambiguousInvoice": {
        const toList = () => this.run([{ type: "navigate", path: "/invoices" }], null);
        const latest = window.location.pathname === "/dashboard" ? targets.findRow(1, null) : null;
        const link = latest && targets.rowButton(latest, "open");
        if (!latest || !link) return toList();
        const number = latest.getAttribute("data-voice-row") ?? "";
        return this.ask("Which one do you want?", [
          { label: "Invoices section", said: /\b(first|1|1st|one|pehla|invoices|section|list)\b/, run: toList },
          {
            label: `Latest invoice ${number}`.trim(),
            said: /\b(second|2|2nd|two|doosra|latest|last|recent|newest)\b/,
            run: () => this.click(link, `Opening ${number}`),
          },
        ]);
      }
      case "duration":
        if (!targets.find("#due_date")) return "Open an invoice first";
        return this.ask(
          "When is payment due?",
          DUE_CHOICES.map(([label, days, said]) => ({ label, said, run: () => this.run([{ type: "set_due", days }], null) })),
        );
      case "row": {
        // The dashboard lists only recent invoices, so "last invoice" there means the latest one.
        const position = c.position === -1 && window.location.pathname === "/dashboard" ? 1 : c.position;
        const row = targets.findRow(position, c.ref);
        const button = row && targets.rowButton(row, c.verb === "open" ? "open" : c.verb);
        if (!row || !button) return null;
        const number = row.getAttribute("data-voice-row") ?? "invoice";
        if (c.verb !== "duplicate") return this.click(button, `${c.verb === "edit" ? "Editing" : "Opening"} ${number}`);
        await this.click(button, `Opening the menu for ${number}`);
        await sleep(200);
        const item = openOptions().find((o) => /duplicate/i.test(o.textContent ?? ""));
        return item ? this.click(item, `Copying ${number}`) : "Pick Duplicate from the menu";
      }
      case "more": {
        const button = targets.find('[data-voice-label^="More actions"]');
        return button ? this.click(button, "Opening more options") : null;
      }
      case "docTypes": {
        const select = targets.find("#doc_type") as HTMLSelectElement | null;
        if (!select) return null;
        const out = await executeDomAction({ type: "click", targetId: "", waitForNext: true }, select);
        if (out.waiting) this.startWaiting(out.waiting);
        return out.message;
      }
      case "template":
      case "ordinal": {
        const open = c.kind === "ordinal" && c.noun !== "template" ? openOptions() : [];
        const choice = c.kind === "ordinal" ? (c.n === -1 ? open.at(-1) : open[c.n - 1]) : undefined;
        if (choice) return this.click(choice, `Choosing ${(choice.textContent ?? "").trim()}`);
        const card = c.kind === "ordinal" && c.noun === "option" ? null : targets.find("[data-voice-template]", document, (el) => !el.closest("[inert]"));
        if (c.kind === "template") return this.run([{ type: "set_template", id: c.id }], null);
        const t = c.n === -1 ? TEMPLATE_TAGS.at(-1) : TEMPLATE_TAGS[c.n - 1];
        if ((card || c.noun === "template") && t) return this.run([{ type: "set_template", id: t.id }], null);
        return "There's no list to choose from right now";
      }
    }
  }

  private withHint(message: string) {
    return window.location.pathname === "/settings" ? `${message}. Want me to save it? Just say “save”` : message;
  }

  private async run(actions: AgentAction[], scan: ScreenScan | null): Promise<string> {
    const parts: string[] = [];
    let navigated = false;
    for (const a of actions) {
      if (isDomAction(a)) {
        const el = scan?.map.get(a.targetId);
        if (!el || navigated) continue; // ids from the old page are stale
        const out = await executeDomAction(a, el);
        this.edited = out.edited ?? this.edited;
        if (a.type === "toggle") this.lastSwitch = el;
        if (out.waiting) {
          this.startWaiting(out.waiting);
          return out.message;
        }
        parts.push(out.edited ? this.withHint(out.message) : out.message);
      } else {
        navigated ||= a.type === "navigate";
        parts.push(await this.perform(a));
      }
    }
    cursor.done();
    return parts.join(" · ");
  }

  /** Show the cursor on what the action is about, then do it. */
  private async perform(a: VoiceAction): Promise<string> {
    if (a.type === "unknown") return NOT_UNDERSTOOD;
    if (a.type === "save" && !targets.find("#line-0-qty")) return this.saveForm();
    // Decide the row once, so the cursor and the edit agree.
    if ((a.type === "set_rate" || a.type === "set_quantity") && a.index === undefined && this.row() >= 0) a = { ...a, index: this.row() };
    if (a.type === "scroll") {
      this.lastScrollAt = Date.now();
      const out = this.host.shell(a);
      cursor.scroll(a.to);
      return out;
    }
    const target = targets.targetFor(a, this.row());
    if (target) await pointAt(target, describe(a));
    if (a.type === "navigate" || a.type === "theme" || a.type === "sidebar") return this.host.shell(a);
    if (a.type === "set_template" && target?.hasAttribute("data-voice-template")) {
      target.click();
      return `Using ${templateLabel(a.id).split(" template")[0]}`;
    }
    const result = emitVoiceAction(a);
    if (result?.message) return a.type === "save" ? "Saving. Want the PDF too? Just say “download”" : result.message;
    if (a.type === "select_calendar_date") {
      this.host.push(`/calendar?day=${a.day}`);
      return `Showing day ${a.day}`;
    }
    return "Open an invoice first";
  }

  private async saveForm(): Promise<string> {
    const button = findSaveButton(this.edited);
    if (!button) return "There's nothing new to save here";
    await this.click(button, "Saving");
    this.edited = null;
    return "Saving your changes";
  }
}

function describe(a: VoiceAction): string {
  switch (a.type) {
    case "set_rate":
      return `Changing the price to ${a.rate}`;
    case "set_quantity":
      return `Changing quantity to ${a.quantity}`;
    case "set_field":
      return `Filling in ${a.field.replace("_", " ")}`;
    case "set_due":
      return "Setting the due date";
    case "set_client":
      return `Choosing ${a.name}`;
    case "set_template":
      return "Changing the design";
    case "delete_item":
      return "Removing the item";
    case "navigate":
      return "Taking you there";
    case "download":
      return "Getting your PDF";
    case "save":
      return "Saving";
    default:
      return "Working on it";
  }
}
