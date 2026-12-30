// In-memory undo / redo history for the invoice editor form. Pure: no React, no browser APIs, so the
// rules are unit-testable on their own. The editor snapshots the whole form, commits a snapshot once
// typing pauses (so one undo step is a burst of typing, not a keystroke), and applies the snapshot
// back into the form on undo / redo.

/** JSON with sorted keys, so "did anything change?" doesn't depend on key order. */
export function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );
}

/** Like `stable`, but an empty string or null counts the same as a missing field (the form adds "" to unset fields). */
function stableLoose(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => {
    if (x === "" || x === null) return undefined;
    return x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x;
  });
}

export const HISTORY_LIMIT = 100;
/** How long the form must be still before an edit becomes its own undo step. */
export const HISTORY_COMMIT_MS = 500;

export type EditHistory<T> = {
  /** Commit `next` as the newest step. Ignored when it equals the current step (so applying an undo never adds a step). */
  record(next: T): void;
  /** Step back. Returns the snapshot to apply, or null when there is nothing to undo. */
  undo(): T | null;
  /** Step forward again. Returns the snapshot to apply, or null when there is nothing to redo. */
  redo(): T | null;
  /** Rewrite every stored snapshot (used to carry server-assigned values into older steps). */
  map(fn: (snapshot: T) => T): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** The step the form currently matches. Never changes the redo branch. */
  present(): T;
  /**
   * Replace the current step without treating it as an edit (keeps redo). Used right after a snapshot is
   * applied: the form may normalise it (empty fields become ""), and what it really became is the step.
   */
  settle(actual: T): void;
  subscribe(listener: () => void): () => void;
  /** Changes whenever the stack changes, for useSyncExternalStore. */
  getVersion(): number;
};

export function createEditHistory<T>(
  initial: T,
  opts: { limit?: number; equal?: (a: T, b: T) => boolean } = {},
): EditHistory<T> {
  const limit = opts.limit ?? HISTORY_LIMIT;
  const equal = opts.equal ?? ((a: T, b: T) => stableLoose(a) === stableLoose(b));
  let past: T[] = [];
  let present = initial;
  let future: T[] = [];
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    version += 1;
    listeners.forEach((l) => l());
  };

  return {
    record(next) {
      if (equal(present, next)) return;
      past.push(present);
      if (past.length > limit) past.shift();
      present = next;
      future = []; // a new edit ends the redo branch
      emit();
    },
    undo() {
      const prev = past.pop();
      if (prev === undefined) return null;
      future.push(present);
      present = prev;
      emit();
      return present;
    },
    redo() {
      const next = future.pop();
      if (next === undefined) return null;
      past.push(present);
      present = next;
      emit();
      return present;
    },
    map(fn) {
      past = past.map(fn);
      present = fn(present);
      future = future.map(fn);
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    present: () => present,
    settle(actual) {
      present = actual;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getVersion: () => version,
  };
}

/**
 * What goes into history: a deep copy of the form without `id`. The id belongs to the saved row, not to
 * the edit, so it is never undone (undoing back past the first save must not make the next save insert
 * a second row).
 */
export function toHistorySnapshot<T extends { id?: unknown }>(values: T): Omit<T, "id"> {
  const copy = structuredClone(values) as { id?: unknown };
  delete copy.id;
  return copy as Omit<T, "id">;
}

/** A snapshot ready to put back into the form: a fresh copy, with the live row id kept. */
export function restoreSnapshot<S extends object, C extends { id?: string }>(snapshot: S, current: C): S & { id: C["id"] } {
  return { ...structuredClone(snapshot), id: current.id };
}

/** The server-assigned values a save writes back into the form. */
export type SavedAssignments = {
  clientIdBefore: string | null;
  clientIdAfter: string | null;
  buyerName: string;
  invoiceNumber: string;
};

type Rebasable = {
  client_id?: string | null;
  invoice_number?: string;
  auto_number?: boolean;
  buyer?: { name?: string | null } | null;
};

/**
 * After a save the server may have assigned an invoice number (auto numbering) and created / linked a
 * saved client. Older steps still carry the proposed number and no client link; restoring one of them
 * would rename the row to the proposed number or make the next save create the client a second time.
 * This carries the assigned values into a stored snapshot.
 */
export function rebaseAfterSave<S extends Rebasable>(snapshot: S, saved: SavedAssignments): S {
  let next = snapshot;
  if (snapshot.auto_number) next = { ...next, invoice_number: saved.invoiceNumber, auto_number: false };
  const sameClient = (snapshot.client_id ?? null) === saved.clientIdBefore;
  const sameName = (snapshot.buyer?.name ?? "").trim() === saved.buyerName.trim();
  if (sameClient && sameName && saved.clientIdBefore !== saved.clientIdAfter) next = { ...next, client_id: saved.clientIdAfter };
  return next;
}
