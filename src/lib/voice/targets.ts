/** Finds the on-screen element each command is about, so the cursor can show it. */
import type { VoiceAction } from "./command-parser";
import type { PanelId } from "./local-router";
import { plain } from "./ordinals";
import { isVisible, labelOf, topDialog } from "./screen-scanner";

type Visible = (el: HTMLElement) => boolean;

export const findAll = (selector: string, root: Document = document, visible: Visible = isVisible): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => visible(el));

export const find = (selector: string, root: Document = document, visible: Visible = isVisible): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>(selector)].find((el) => visible(el)) ?? null;

const byText = (text: RegExp, root: Document, visible: Visible) =>
  [...root.querySelectorAll<HTMLElement>("main button, main a[href]")].find((el) => text.test((el.textContent ?? "").trim()) && visible(el)) ?? null;

export const panelPill = (id: PanelId, root: Document = document, visible: Visible = isVisible) => find(`[data-voice-panel="${id}"]`, root, visible);

const openedAt = (el: HTMLElement) => Number(el.getAttribute("data-opened-at") ?? 0);

/** The section or gallery opened most recently and still open. */
export function lastOpenPanel(root: Document = document, visible: Visible = isVisible): HTMLElement | null {
  const open = [...root.querySelectorAll<HTMLElement>('[data-voice-panel][aria-expanded="true"]')].filter((el) => visible(el));
  return open.sort((a, b) => openedAt(b) - openedAt(a))[0] ?? null;
}

/** A dropdown, menu or dialog on top of the page. */
export const openPopover = (root: Document = document, visible: Visible = isVisible) =>
  find('dialog[open], [role="dialog"], [role="menu"], [role="listbox"]', root, visible);

const WORDS_TO_DROP = new Set(["the", "show", "a", "on", "my", "of", "switch", "toggle"]);
const keyWords = (s: string) => plain(s).split(" ").filter((w) => w && !WORDS_TO_DROP.has(w));

/** The toggle switch a phrase names; with no name, the only switch inside the last opened panel. */
export function findSwitch(name: string | null, root: Document = document, visible: Visible = isVisible): HTMLElement | null {
  const all = [...root.querySelectorAll<HTMLElement>('input[role="switch"], [data-voice-kind="toggle_switch"]')].filter((el) => visible(el));
  if (!name) {
    const panel = lastOpenPanel(root, visible);
    const body = panel?.getAttribute("aria-controls");
    const inside = body ? all.filter((el) => root.getElementById(body)?.contains(el)) : [];
    return inside.length === 1 ? inside[0] : null;
  }
  const wanted = keyWords(name);
  if (!wanted.length) return null;
  const hits = all.filter((el) => {
    const label = keyWords(labelOf(el));
    return wanted.every((w) => label.includes(w));
  });
  return hits.length === 1 ? hits[0] : null;
}

/** An enabled button or link inside the top-most dialog whose label or text matches. */
export function dialogButton(match: RegExp, root: Document = document, visible: Visible = isVisible): HTMLElement | null {
  const dialog = topDialog(root, visible);
  if (!dialog) return null;
  return (
    [...dialog.querySelectorAll<HTMLElement>("button, a[href]")].find((b) => {
      const text = (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
      return match.test(text) && !(b as HTMLButtonElement).disabled && visible(b);
    }) ?? null
  );
}

export type RowVerb = "view" | "open" | "edit" | "duplicate" | "more";

/** A row of the invoice list by position (1 = newest, -1 = last) or invoice number. */
export function findRow(position: number | null, ref: string | null, root: Document = document, visible: Visible = isVisible): HTMLElement | null {
  const rows = [...root.querySelectorAll<HTMLElement>("[data-voice-row]")].filter((el) => visible(el));
  if (position !== null) return (position === -1 ? rows.at(-1) : rows[position - 1]) ?? null;
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/0+(\d)/g, "$1");
  const q = squash(ref ?? "");
  const hits = rows.filter((r) => q && squash(r.getAttribute("data-voice-row") ?? "").endsWith(q));
  if (hits.length === 1) return hits[0];
  const said = plain(ref ?? "");
  const byClient = said.length >= 3 ? rows.filter((r) => plain(r.getAttribute("data-voice-client") ?? "").includes(said)) : [];
  return byClient.length === 1 ? byClient[0] : null;
}

export const rowButton = (row: HTMLElement, verb: RowVerb) =>
  row.querySelector<HTMLElement>(`[data-voice-row-action="${verb === "duplicate" ? "more" : verb}"]`);

const BUYER_INPUT: Record<string, string> = {
  pan: "buyer-pan", gstin: "buyer-gstin", contact_person: "buyer-contact", address: "buyer-address", city: "buyer-city",
  state: "buyer-state_code", pincode: "buyer-pincode", email: "buyer-email", phone: "buyer-phone",
};

/** What the cursor should point at for a form or shell action (null when nothing on screen stands for it). */
export function targetFor(action: VoiceAction, row: number, root: Document = document, visible: Visible = isVisible): HTMLElement | null {
  const q = (s: string) => find(s, root, visible);
  switch (action.type) {
    case "set_rate":
      return q(`#line-${action.index ?? row}-rate`);
    case "set_quantity":
      return q(`#line-${action.index ?? row}-qty`);
    case "delete_item": {
      const i = action.index === -1 ? root.querySelectorAll('[aria-label^="Remove item "]').length - 1 : action.index;
      return q(`[aria-label="Remove item ${i + 1}"]`);
    }
    case "add_items":
      return q("[data-voice-add-item]");
    case "set_client":
      return q("#buyer-name") ?? q("#from");
    case "set_field":
      return q(`#${BUYER_INPUT[action.field]}`);
    case "set_due":
      return q("#due_date");
    case "set_template":
      return q(`[data-voice-template="${action.id}"]`) ?? panelPill("templates", root, visible);
    case "toggle_proforma":
      return byText(/^Proforma (on|off)$/, root, visible);
    case "save":
      return byText(/^Save( changes)?$/, root, visible);
    case "download":
      return byText(/^(Download|Preparing…)$/, root, visible) ?? q('[aria-label="Download PDF"]');
    case "undo":
      return q('[aria-label="Undo"]');
    case "redo":
      return q('[aria-label="Redo"]');
    case "select_calendar_date":
      return q(`[data-date$="-${String(action.day).padStart(2, "0")}"]`);
    case "navigate": {
      const path = action.path.split("?")[0];
      return q(`nav a[href="${path}"]`) ?? q(`aside a[href="${path}"]`);
    }
    case "theme":
      return q('[aria-label^="Theme"], [aria-label="Switch light or dark mode"]');
    case "sidebar":
      return q('[aria-label="Collapse sidebar"], [aria-label="Expand sidebar"]');
    default:
      return null;
  }
}
