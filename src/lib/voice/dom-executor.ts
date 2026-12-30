/** Performs one screen action on a real element, with the agent cursor showing where. */
import { cursor } from "./cursor-store";
import type { DomAction } from "./intent";
import { matchOption } from "./option-match";
import { isVisible, labelOf, visualTarget } from "./screen-scanner";

export type Waiting = { trigger: HTMLElement; label: string };
export type Outcome = { message: string; waiting?: Waiting; edited?: HTMLElement };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const textOf = (el: Element) => (el.textContent ?? "").trim();

/** Set a value the way typing would, so React and autosave see it. */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Some listboxes choose on mousedown, others on click. */
function press(el: HTMLElement) {
  const win = el.ownerDocument.defaultView!;
  el.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new win.MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  if (el.isConnected) el.click();
}

export function openOptions(root: Document = document, visible = isVisible): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[role="option"],[role="menuitem"]')].filter((el) => visible(el));
}

/** Hidden inside a scrolling popup even though it is within the window. */
export function clippedByParent(el: HTMLElement, r: { top: number; bottom: number }): boolean {
  for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 4) continue;
    const box = p.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom) return true;
  }
  return false;
}

/** Bring the target on screen and glide the cursor to it. */
export async function pointAt(el: HTMLElement, message: string) {
  const target = visualTarget(el);
  const r = target.getBoundingClientRect();
  if (r.top < 60 || r.bottom > window.innerHeight - 20 || clippedByParent(target, r)) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    await sleep(reduce ? 0 : 320);
  }
  cursor.moveTo(target.getBoundingClientRect(), message);
  await sleep(520);
  cursor.tap();
  await sleep(120);
}

function chooseNative(select: HTMLSelectElement, spoken: string): string | null {
  const options = [...select.options].filter((o) => !o.disabled);
  const i = matchOption(spoken, options.map(textOf));
  if (i < 0) return null;
  setNativeValue(select, options[i].value);
  return textOf(options[i]);
}

function waitFor(trigger: HTMLElement, options: string[]): Outcome {
  cursor.wait("Which one? Say its name or number", options);
  return { message: "Which one? Say its name or number", waiting: { trigger, label: labelOf(trigger) || "Choice" } };
}

export async function executeDomAction(action: DomAction, el: HTMLElement): Promise<Outcome> {
  if (!el.isConnected) return { message: "The screen changed — try again" };
  const name = labelOf(el);
  switch (action.type) {
    case "toggle": {
      await pointAt(el, `Toggling ${name}`);
      const on = (el as HTMLInputElement).checked ?? el.getAttribute("aria-checked") === "true";
      const want = action.state === "flip" ? !on : action.state === "on";
      if (want !== on) el.click();
      return { message: `${name}: ${want ? "on" : "off"}`, edited: el };
    }
    case "fill": {
      await pointAt(el, action.value ? `Setting ${name} → ${action.value}` : `Clearing ${name}`);
      setNativeValue(el as HTMLInputElement, action.value);
      return { message: action.value ? `${name}: ${action.value}` : `Cleared ${name}`, edited: el };
    }
    case "select": {
      await pointAt(el, `Choosing ${action.optionText}`);
      if (el.tagName === "SELECT") {
        const chosen = chooseNative(el as HTMLSelectElement, action.optionText);
        return chosen ? { message: `${name}: ${chosen}`, edited: el } : { message: `No option like “${action.optionText}”` };
      }
      el.focus();
      el.click();
      await sleep(120);
      const options = openOptions();
      const i = matchOption(action.optionText, options.map(textOf));
      if (i < 0) return options.length ? waitFor(el, options.map(textOf)) : { message: `No option like “${action.optionText}”` };
      const chosen = textOf(options[i]);
      press(options[i]);
      el.blur();
      return { message: `${name}: ${chosen}`, edited: el };
    }
    case "click": {
      await pointAt(el, action.statusText || `Opening ${name}`);
      if (el.tagName === "SELECT") {
        // A native dropdown can't be opened by script, so the cursor card lists the choices.
        if (action.waitForNext) return waitFor(el, [...(el as HTMLSelectElement).options].map(textOf));
        el.focus();
        return { message: name };
      }
      el.focus();
      el.click();
      if (!action.waitForNext) return { message: name };
      await sleep(120);
      return waitFor(el, openOptions().map(textOf));
    }
  }
}

export function cancelWaiting(waiting: Waiting) {
  const win = waiting.trigger.ownerDocument.defaultView!;
  waiting.trigger.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  waiting.trigger.blur();
  cursor.hide();
}

/** Apply the spoken choice to an open dropdown; null when it names none of the options. */
export async function pickWaiting(waiting: Waiting, spoken: string, visible = isVisible): Promise<Outcome | null> {
  const { trigger, label } = waiting;
  if (!trigger.isConnected) return null;
  if (trigger.tagName === "SELECT") {
    const chosen = chooseNative(trigger as HTMLSelectElement, spoken);
    return chosen ? { message: `${label}: ${chosen}`, edited: trigger } : null;
  }
  const options = openOptions(trigger.ownerDocument, visible);
  const i = matchOption(spoken, options.map(textOf));
  if (i < 0) return null;
  const chosen = textOf(options[i]);
  press(options[i]);
  trigger.blur();
  return { message: `${label}: ${chosen}`, edited: trigger };
}

/** The Save button of the form last edited by voice, else the only Save button on the page. */
export function findSaveButton(edited: HTMLElement | null, root: Document = document, visible = isVisible): HTMLButtonElement | null {
  const isSave = (b: HTMLButtonElement) => /^save/i.test(textOf(b)) && !b.disabled && visible(b);
  // Save buttons are disabled until their form changes, so one enabled button is the answer.
  const enabled = [...root.querySelectorAll<HTMLButtonElement>("main button")].filter(isSave);
  if (enabled.length === 1) return enabled[0];
  const near = edited?.isConnected ? [...(edited.closest("form")?.querySelectorAll("button") ?? [])].find(isSave) : undefined;
  if (near) return near;
  return null;
}
