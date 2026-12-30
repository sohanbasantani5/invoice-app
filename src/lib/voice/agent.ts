/** Decides what one utterance does: waiting-mode pick, local shortcut, or the intent brain plus execution. */
import { parseCommand, type ShellVoiceAction } from "./command-parser";
import { cursor } from "./cursor-store";
import { cancelWaiting, executeDomAction, findSaveButton, pickWaiting, pointAt, type Waiting } from "./dom-executor";
import { isDomAction, isFastPath, type AgentAction } from "./intent";
import { isCancel } from "./option-match";
import { scanScreen, type ScreenScan } from "./screen-scanner";
import { emitVoiceAction, readVoiceContext } from "./voice-bus";

export const NOT_UNDERSTOOD = "Didn't catch that — try again";

/** Actions safe to take from the local parser when the brain is failing. */
const HARMLESS = new Set(["navigate", "scroll", "theme", "sidebar", "save", "undo", "redo"]);

type Brain = { kind: "ok"; actions: AgentAction[]; then?: string } | { kind: "local" } | { kind: "failed"; message?: string };
const BUSY = "Voice limit reached — wait a minute and retry";

export type AgentHost = {
  /** Shell actions (navigation, scroll, theme, sidebar); returns the badge text. */
  shell: (action: ShellVoiceAction) => string;
  push: (path: string) => void;
  thinking: () => void;
};

async function askBrain(transcript: string, scan: ScreenScan): Promise<Brain> {
  try {
    const res = await fetch("/api/voice/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, route: window.location.pathname + window.location.search, elements: scan.items, ...readVoiceContext() }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { kind: "failed", message: res.status === 429 ? BUSY : undefined };
    const data = (await res.json()) as { fallback?: boolean; actions?: AgentAction[]; then?: string };
    if (data.fallback) return { kind: "local" }; // no API key configured
    return data.actions?.length || data.then ? { kind: "ok", actions: data.actions ?? [], then: data.then } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/** Resolve once the new route is rendered (bounded; runs only during a chained command). */
async function routeReady(path: string) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60; i++) {
    const here = window.location.pathname + window.location.search;
    if (here === path && !document.querySelector('main [role="status"][aria-label="Loading"]')) break;
    await sleep(100);
  }
  await sleep(300);
}

export class VoiceAgent {
  private waiting: Waiting | null = null;
  private edited: HTMLElement | null = null;

  constructor(private readonly host: AgentHost) {}

  reset() {
    if (this.waiting) cancelWaiting(this.waiting);
    this.waiting = null;
    cursor.hide();
  }

  get isWaiting() {
    return !!this.waiting;
  }

  async handle(spoken: string, depth = 0): Promise<string> {
    if (this.waiting) {
      if (isCancel(spoken)) {
        this.reset();
        return "Closed";
      }
      const picked = await pickWaiting(this.waiting, spoken);
      if (picked) {
        this.waiting = null;
        this.edited = picked.edited ?? this.edited;
        cursor.done();
        return this.withSaveHint(picked.message);
      }
      if (!isFastPath(spoken)) return "Waiting — say an option, or “cancel”";
      this.reset();
    }

    if (isFastPath(spoken)) return this.run(parseCommand(spoken), null);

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

  private withSaveHint(message: string) {
    return window.location.pathname === "/settings" ? `${message} · say “save” to apply` : message;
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
        if (out.waiting) {
          this.waiting = out.waiting;
          return out.message;
        }
        parts.push(out.edited ? this.withSaveHint(out.message) : out.message);
      } else if (a.type === "navigate" || a.type === "scroll" || a.type === "theme" || a.type === "sidebar" || a.type === "unknown") {
        navigated ||= a.type === "navigate";
        parts.push(a.type === "unknown" ? NOT_UNDERSTOOD : this.host.shell(a));
      } else {
        const result = emitVoiceAction(a);
        if (result?.message) parts.push(result.message);
        else if (a.type === "select_calendar_date") {
          this.host.push(`/calendar?day=${a.day}`);
          parts.push(`Calendar, day ${a.day}`);
        } else if (a.type === "save") parts.push(await this.saveForm());
        else parts.push("Open an invoice first");
      }
    }
    cursor.done();
    return parts.join(" · ");
  }

  private async saveForm(): Promise<string> {
    const button = findSaveButton(this.edited);
    if (!button) return "Nothing to save here";
    await pointAt(button, "Saving");
    button.click();
    this.edited = null;
    return "Saving";
  }
}
