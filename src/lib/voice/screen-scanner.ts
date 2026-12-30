/**
 * Reads what is on screen into a compact list the intent brain can act on. Runs only when a voice command
 * fires (no observers, no render work) and never changes the DOM.
 */

export type ScanKind = "input" | "textarea" | "select" | "toggle_switch" | "section_panel" | "template" | "checkbox" | "button" | "link" | "tab" | "combobox" | "option" | "day";

export type ScanItem = {
  id: string;
  kind: ScanKind;
  label: string;
  value?: string;
  checked?: boolean;
  expanded?: boolean;
  options?: string[];
};

export type ScreenScan = { items: ScanItem[]; map: Map<string, HTMLElement> };

const SELECTOR = [
  "input", "textarea", "select", "button", "a[href]", '[role="switch"]', '[role="checkbox"]', '[role="combobox"]',
  '[role="tab"]', '[role="option"]', '[role="menuitem"]', "[data-date]", "[data-voice-label]",
].join(",");

const SKIP_INPUT = new Set(["hidden", "password", "file"]);
/** Values that stay in the browser: the brain only needs to know the field is filled. */
const PRIVATE = /gstin|\bpan\b|account|ifsc|\bupi\b|e-?mail|phone|mobile/i;
export const MAX_ITEMS = 90;

const clean = (s: string | null | undefined, max = 60) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function kindOf(el: Element): ScanKind {
  const role = el.getAttribute("role");
  const tag = el.tagName;
  const type = tag === "INPUT" ? (el as HTMLInputElement).type : "";
  const forced = el.getAttribute("data-voice-kind") as ScanKind | null;
  if (forced) return forced;
  if (role === "switch") return "toggle_switch";
  if (role === "checkbox" || type === "checkbox" || type === "radio") return "checkbox";
  if (el.hasAttribute("data-date")) return "day";
  if (role === "option" || role === "menuitem") return "option";
  if (role === "tab") return "tab";
  if (role === "combobox") return "combobox";
  if (tag === "SELECT") return "select";
  if (tag === "TEXTAREA") return "textarea";
  if (tag === "INPUT" && !["button", "submit", "reset"].includes(type)) return "input";
  if (tag === "A") return "link";
  return "button";
}

/** Text of a <label> without the text of controls inside it (select options, typed text). */
function labelText(label: Element): string {
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll("input,select,textarea").forEach((n) => n.remove());
  // A switch label holds a title span and a description; the title is the name.
  const title = copy.querySelector("span > span");
  return clean(title?.textContent || copy.textContent);
}

export function labelOf(el: HTMLElement): string {
  const own = el.getAttribute("data-voice-label") || el.getAttribute("aria-label");
  if (own) return clean(own);
  const doc = el.ownerDocument;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
    const forLabel = el.id ? doc.querySelector(`label[for="${el.id.replace(/["\\]/g, "\\$&")}"]`) : null;
    const label = forLabel ?? el.closest("label");
    if (label && labelText(label)) return labelText(label);
    let node: Element | null = el;
    for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
      for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (/^(LABEL|H[1-6]|LEGEND|P|SPAN)$/.test(prev.tagName) && clean(prev.textContent)) return clean(prev.textContent);
      }
    }
    return clean(el.getAttribute("placeholder") || el.getAttribute("name"));
  }
  return clean(el.textContent || el.getAttribute("title") || el.getAttribute("placeholder"));
}

/** The element a person sees for a control (switches are a screen-reader-only checkbox inside a label). */
export function visualTarget(el: HTMLElement): HTMLElement {
  if (el.tagName === "INPUT" && /checkbox|radio/.test((el as HTMLInputElement).type) && el.classList.contains("sr-only")) {
    return el.parentElement ?? el;
  }
  return el;
}

export function isVisible(el: HTMLElement): boolean {
  if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  const box = visualTarget(el);
  const style = box.ownerDocument.defaultView?.getComputedStyle(box);
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  const r = box.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}

function priority(el: HTMLElement, kind: ScanKind): number {
  if (kind === "option") return 0;
  if (el.closest('dialog,[role="dialog"],[role="listbox"],[role="menu"]')) return 1;
  if (el.closest("main")) return kind === "button" || kind === "link" || kind === "day" ? 3 : 2;
  if (el.closest("nav,aside")) return 4;
  return 5;
}

/** The top-most visible dialog (Quick preview, a modal form), or null. Later in the page means on top. */
export function topDialog(root: Document = document, visible: (el: HTMLElement) => boolean = isVisible): HTMLElement | null {
  const all = [...root.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]')].filter((el) => !el.closest("[data-voice-assistant],[data-agent-cursor]") && visible(el));
  return all.at(-1) ?? null;
}

export function scanScreen(root: Document = document, visible: (el: HTMLElement) => boolean = isVisible): ScreenScan {
  const found: { el: HTMLElement; item: Omit<ScanItem, "id">; rank: number; order: number }[] = [];
  // While a dialog is open, the dimmed page behind it is not part of the screen. Menu items and options
  // belong to the dialog too, even though their popups are rendered outside it.
  const dialog = topDialog(root, visible);
  const nodes = dialog
    ? [...new Set([...dialog.querySelectorAll<HTMLElement>(SELECTOR), ...root.querySelectorAll<HTMLElement>('[role="option"],[role="menuitem"]')])]
    : root.querySelectorAll<HTMLElement>(SELECTOR);
  for (let order = 0; order < nodes.length; order++) {
    const el = nodes[order];
    if (el.closest("[data-voice-assistant],[data-agent-cursor],[data-voice-skip]")) continue;
    if (el.tagName === "INPUT" && SKIP_INPUT.has((el as HTMLInputElement).type)) continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") continue;
    if (!visible(el)) continue;
    const kind = kindOf(el);
    const label = labelOf(el);
    if (!label) continue;
    const item: Omit<ScanItem, "id"> = { kind, label };
    if (kind === "toggle_switch" || kind === "checkbox") {
      item.checked = (el as HTMLInputElement).checked ?? el.getAttribute("aria-checked") === "true";
    } else if (kind === "select") {
      const s = el as HTMLSelectElement;
      item.value = clean(s.selectedOptions[0]?.textContent, 40);
      item.options = [...s.options].slice(0, 45).map((o) => clean(o.textContent, 40));
    } else if ((kind === "input" || kind === "textarea" || kind === "combobox") && "value" in el) {
      const value = clean((el as HTMLInputElement).value, 40);
      if (value) item.value = PRIVATE.test(label) ? "(filled)" : value;
    }
    if (el.hasAttribute("aria-expanded")) item.expanded = el.getAttribute("aria-expanded") === "true";
    found.push({ el, item, rank: priority(el, kind), order });
  }
  const kept = found.sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, MAX_ITEMS);
  const map = new Map<string, HTMLElement>();
  const items = kept.map((f, i) => {
    const id = `e${i + 1}`;
    map.set(id, f.el);
    return { id, ...f.item };
  });
  return { items, map };
}
