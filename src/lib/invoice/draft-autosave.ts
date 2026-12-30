// Silent draft auto-save: when it may run and how it is scheduled. Pure (no React, no server calls), so
// the rules are unit-testable. The editor supplies `read` (current form state) and `save` (the real
// save), and notifies the autosaver on every edit.

import { stable } from "./edit-history";

/** Quiet period after the last edit before a draft is saved. */
export const AUTOSAVE_DELAY_MS = 2500;

type FormLike = {
  id?: string | null;
  buyer?: { name?: string | null } | null;
  lines?: { name?: string | null }[] | null;
};

/** A client name or at least one named line item. A blank form has neither. */
export function hasContent(values: FormLike): boolean {
  return !!values.buyer?.name?.trim() || !!values.lines?.some((l) => l.name?.trim());
}

export type AutosaveInput = {
  /** Invoice status. Only drafts are ever auto-saved. */
  status: string;
  values: FormLike;
  /** stable() of the form as last saved. */
  lastSaved: string;
};

/**
 * Auto-save only touches drafts that changed. A new invoice with no row yet is saved only once it has
 * content, so opening /invoices/new never creates a blank invoice. A draft that already has a row is
 * saved even if an edit (or an undo) empties it, so what is on screen is what is stored.
 */
export function shouldAutosave({ status, values, lastSaved }: AutosaveInput): boolean {
  if (status !== "draft") return false; // sent / paid / cancelled change only on an explicit Save
  if (stable(values) === lastSaved) return false; // nothing changed
  if (!values.id && !hasContent(values)) return false; // never create a blank invoice
  return true;
}

export type DraftAutosaver = {
  /** Call after every edit: (re)starts the quiet period, or cancels it if there is nothing to save. */
  notify(): void;
  /** Save right now if there is something to save (tab hidden, page closing). */
  flush(): Promise<void>;
  cancel(): void;
  /** True while a save is waiting for the quiet period to pass. */
  pending(): boolean;
};

export function createDraftAutosaver(opts: {
  delayMs?: number;
  read: () => AutosaveInput & { saving: boolean };
  save: () => Promise<unknown>;
}): DraftAutosaver {
  const delay = opts.delayMs ?? AUTOSAVE_DELAY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function run(): Promise<void> {
    clear();
    const state = opts.read();
    if (!shouldAutosave(state)) return;
    if (state.saving) {
      // A save is already running and does not include the newest edits: look again afterwards.
      timer = setTimeout(() => void run(), delay);
      return;
    }
    try {
      await opts.save();
    } catch {
      // Silent by design. The status text still says "Unsaved changes"; the next edit retries.
    }
  }

  return {
    notify() {
      clear();
      if (shouldAutosave(opts.read())) timer = setTimeout(() => void run(), delay);
    },
    flush: run,
    cancel: clear,
    pending: () => timer !== null,
  };
}
