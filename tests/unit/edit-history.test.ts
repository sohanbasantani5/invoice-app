import { describe, expect, it, vi } from "vitest";
import {
  createEditHistory,
  HISTORY_COMMIT_MS,
  rebaseAfterSave,
  restoreSnapshot,
  stable,
  toHistorySnapshot,
} from "@/lib/invoice/edit-history";

type Form = { id?: string; buyer: { name: string }; lines: { key: string; name: string }[]; template_id: string };
const form = (over: Partial<Form> = {}): Form => ({ buyer: { name: "" }, lines: [{ key: "a", name: "" }], template_id: "default", ...over });

describe("createEditHistory", () => {
  it("starts with nothing to undo or redo", () => {
    const h = createEditHistory(form());
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBeNull();
  });

  it("undo restores the previous snapshot and redo brings the next one back", () => {
    const s0 = form();
    const s1 = form({ buyer: { name: "Acme" } });
    const s2 = form({ buyer: { name: "Acme" }, lines: [{ key: "a", name: "Podcast edit" }] });
    const h = createEditHistory(s0);
    h.record(s1);
    h.record(s2);
    expect(h.undo()).toEqual(s1);
    expect(h.undo()).toEqual(s0);
    expect(h.canUndo()).toBe(false);
    expect(h.redo()).toEqual(s1);
    expect(h.redo()).toEqual(s2);
    expect(h.canRedo()).toBe(false);
  });

  it("covers dropdowns, template switches and line add / remove / reorder as ordinary steps", () => {
    const h = createEditHistory(form());
    const withTwo = form({ lines: [{ key: "a", name: "A" }, { key: "b", name: "B" }] });
    const reordered = form({ lines: [{ key: "b", name: "B" }, { key: "a", name: "A" }] });
    const removed = form({ lines: [{ key: "b", name: "B" }] });
    const retemplated = form({ lines: [{ key: "b", name: "B" }], template_id: "rose" });
    [withTwo, reordered, removed, retemplated].forEach((s) => h.record(s));
    expect(h.undo()).toEqual(removed);
    expect(h.undo()).toEqual(reordered);
    expect(h.undo()).toEqual(withTwo);
    expect(h.undo()).toEqual(form());
  });

  it("ignores a snapshot equal to the current one, so applying an undo never adds a step", () => {
    const s0 = form();
    const s1 = form({ buyer: { name: "Acme" } });
    const h = createEditHistory(s0);
    h.record(s1);
    const back = h.undo()!;
    h.record(structuredClone(back)); // what the editor's change-watcher records after the form is reset
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true); // redo is still there
    expect(h.redo()).toEqual(s1);
  });

  it("treats key order as irrelevant when comparing", () => {
    const h = createEditHistory({ a: 1, b: 2 });
    h.record({ b: 2, a: 1 });
    expect(h.canUndo()).toBe(false);
  });

  it("a new edit after an undo ends the redo branch", () => {
    const h = createEditHistory(form());
    h.record(form({ buyer: { name: "A" } }));
    h.record(form({ buyer: { name: "AB" } }));
    h.undo();
    expect(h.canRedo()).toBe(true);
    h.record(form({ buyer: { name: "Z" } }));
    expect(h.canRedo()).toBe(false);
    expect(h.undo()).toEqual(form({ buyer: { name: "A" } }));
  });

  it("keeps at most `limit` steps, dropping the oldest", () => {
    const h = createEditHistory(0, { limit: 3 });
    [1, 2, 3, 4, 5].forEach((n) => h.record(n));
    expect([h.undo(), h.undo(), h.undo(), h.undo()]).toEqual([4, 3, 2, null]);
  });

  it("notifies subscribers when the stack changes, not otherwise", () => {
    const h = createEditHistory(form());
    const seen = vi.fn();
    const off = h.subscribe(seen);
    const v0 = h.getVersion();
    h.record(form()); // no change
    expect(seen).not.toHaveBeenCalled();
    expect(h.getVersion()).toBe(v0);
    h.record(form({ buyer: { name: "Acme" } }));
    h.undo();
    h.redo();
    expect(seen).toHaveBeenCalledTimes(3);
    expect(h.getVersion()).toBe(v0 + 3);
    off();
    h.undo();
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it("commits a burst of typing as one step when the editor records once it pauses", () => {
    // The editor records only HISTORY_COMMIT_MS after the last change; it never records every keystroke.
    expect(HISTORY_COMMIT_MS).toBeGreaterThanOrEqual(300);
    const h = createEditHistory(form());
    h.record(form({ buyer: { name: "Acme Studios Pvt Ltd" } })); // "Acme Studios Pvt Ltd" typed in one go
    expect(h.undo()).toEqual(form());
  });
});

describe("snapshots never carry the row id", () => {
  const live: Form = form({ id: "row-1", buyer: { name: "Acme" } });

  it("toHistorySnapshot drops id and returns a deep copy", () => {
    const s = toHistorySnapshot(live);
    expect("id" in s).toBe(false);
    live.lines[0].name = "changed after the snapshot";
    expect(s.lines[0].name).toBe("");
    live.lines[0].name = "";
  });

  it("restoreSnapshot puts back the LIVE id, so undoing past the first save cannot create a second row", () => {
    const beforeFirstSave = toHistorySnapshot(form({ buyer: { name: "Acme" } })); // taken while there was no row
    const restored = restoreSnapshot(beforeFirstSave, { id: "row-1" });
    expect(restored.id).toBe("row-1");
    expect(restored.buyer.name).toBe("Acme");
  });

  it("restoreSnapshot returns a copy, so the form cannot mutate the stored step", () => {
    const stored = toHistorySnapshot(live);
    const restored = restoreSnapshot(stored, { id: "row-1" });
    restored.lines[0].name = "mutated by the form";
    expect(stored.lines[0].name).toBe("");
  });

  it("equal forms with different ids are the same step", () => {
    expect(stable(toHistorySnapshot({ ...live, id: "a" }))).toBe(stable(toHistorySnapshot({ ...live, id: "b" })));
  });
});

describe("rebaseAfterSave carries server-assigned values into older steps", () => {
  type S = { client_id: string | null; invoice_number: string; auto_number: boolean; buyer: { name: string } };
  const proposed: S = { client_id: null, invoice_number: "INV/003", auto_number: true, buyer: { name: "Acme" } };
  const saved = { clientIdBefore: null, clientIdAfter: "client-9", buyerName: "Acme", invoiceNumber: "INV/004" };

  it("replaces the proposed invoice number with the one the server assigned", () => {
    expect(rebaseAfterSave(proposed, saved)).toMatchObject({ invoice_number: "INV/004", auto_number: false });
  });

  it("links a step with the same unlinked client to the client the save created", () => {
    expect(rebaseAfterSave(proposed, saved).client_id).toBe("client-9");
  });

  it("leaves a step for a different client alone", () => {
    const other: S = { ...proposed, buyer: { name: "Someone Else" } };
    expect(rebaseAfterSave(other, saved).client_id).toBeNull();
  });

  it("leaves a step that is already linked elsewhere alone", () => {
    const linked: S = { ...proposed, client_id: "client-1", auto_number: false, invoice_number: "INV/001" };
    expect(rebaseAfterSave(linked, saved)).toEqual(linked);
  });

  it("does nothing when the save did not change the client", () => {
    const s = { ...saved, clientIdAfter: null };
    expect(rebaseAfterSave({ ...proposed, auto_number: false }, s).client_id).toBeNull();
  });

  it("applied with history.map it keeps present and past consistent with the form", () => {
    const h = createEditHistory<S>(proposed);
    h.record({ ...proposed, buyer: { name: "Acme" }, invoice_number: "INV/003" });
    h.map((s) => rebaseAfterSave(s, saved));
    expect(h.present()).toMatchObject({ invoice_number: "INV/004", client_id: "client-9" });
  });
});


describe("empty-field normalisation", () => {
  it("treats a missing field and an empty string as the same step, so redo survives", () => {
    const h = createEditHistory<Record<string, unknown>>({ a: "x" });
    h.record({ a: "y" });
    h.undo();
    h.record({ a: "x", reference_date: "" });
    expect(h.canRedo()).toBe(true);
    expect(h.redo()).toEqual({ a: "y" });
  });
});
