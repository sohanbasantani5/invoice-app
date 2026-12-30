import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS, createDraftAutosaver, hasContent, shouldAutosave } from "@/lib/invoice/draft-autosave";
import { stable } from "@/lib/invoice/edit-history";

type Form = { id?: string; buyer: { name: string }; lines: { name: string }[]; note?: string };
const blank = (): Form => ({ buyer: { name: "" }, lines: [{ name: "" }] });

describe("hasContent", () => {
  it("a blank form has none", () => expect(hasContent(blank())).toBe(false));
  it("a client name counts", () => expect(hasContent({ ...blank(), buyer: { name: "Acme" } })).toBe(true));
  it("one named line counts", () => expect(hasContent({ ...blank(), lines: [{ name: "Podcast edit" }] })).toBe(true));
  it("whitespace does not count", () => expect(hasContent({ buyer: { name: "   " }, lines: [{ name: "  " }] })).toBe(false));
});

describe("shouldAutosave", () => {
  it("never saves a blank /invoices/new, even when it differs from what was loaded", () => {
    const values: Form = { ...blank(), note: "typed something that is not a client or an item" };
    expect(shouldAutosave({ status: "draft", values, lastSaved: stable(blank()) })).toBe(false);
  });

  it("saves a new invoice once it has a client", () => {
    const values = { ...blank(), buyer: { name: "Acme" } };
    expect(shouldAutosave({ status: "draft", values, lastSaved: stable(blank()) })).toBe(true);
  });

  it("saves a new invoice once it has a named line item", () => {
    const values = { ...blank(), lines: [{ name: "Podcast edit" }] };
    expect(shouldAutosave({ status: "draft", values, lastSaved: stable(blank()) })).toBe(true);
  });

  it("does nothing when nothing changed", () => {
    const values = { ...blank(), buyer: { name: "Acme" } };
    expect(shouldAutosave({ status: "draft", values, lastSaved: stable(values) })).toBe(false);
  });

  it("saves an existing draft that changed", () => {
    const saved: Form = { id: "row-1", buyer: { name: "Acme" }, lines: [{ name: "A" }] };
    const edited: Form = { ...saved, note: "x" };
    expect(shouldAutosave({ status: "draft", values: edited, lastSaved: stable(saved) })).toBe(true);
  });

  it("still saves an existing draft that an edit or an undo emptied (the row already exists)", () => {
    const saved: Form = { id: "row-1", buyer: { name: "Acme" }, lines: [{ name: "A" }] };
    expect(shouldAutosave({ status: "draft", values: { id: "row-1", ...blank() }, lastSaved: stable(saved) })).toBe(true);
  });

  it.each(["sent", "paid", "partially_paid", "cancelled"])("never auto-saves a %s invoice", (status) => {
    const saved: Form = { id: "row-1", buyer: { name: "Acme" }, lines: [{ name: "A" }] };
    const edited: Form = { ...saved, note: "edited" };
    expect(shouldAutosave({ status, values: edited, lastSaved: stable(saved) })).toBe(false);
  });
});

describe("createDraftAutosaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A tiny editor: form state, a fake server that upserts by id, and the autosaver wired to them. */
  function rig(status = "draft") {
    const state = { values: blank() as Form, lastSaved: stable(blank()), saving: false, status };
    const rows = new Map<string, Form>();
    let nextId = 1;
    const calls: string[] = [];
    let release: (() => void) | null = null;
    const autosaver = createDraftAutosaver({
      read: () => ({ status: state.status, values: state.values, lastSaved: state.lastSaved, saving: state.saving }),
      save: async () => {
        state.saving = true;
        const sent = structuredClone(state.values); // what this save carries
        calls.push(sent.id ? `update ${sent.id}` : "insert");
        if (release === null && (globalThis as { __holdSave?: boolean }).__holdSave) await new Promise<void>((r) => (release = r));
        const id = sent.id ?? `row-${nextId++}`;
        rows.set(id, { ...sent, id }); // upsert by id: the same row is updated in place
        if (!state.values.id) state.values = { ...state.values, id };
        state.lastSaved = stable({ ...sent, id });
        state.saving = false;
      },
    });
    const edit = (patch: Partial<Form>) => {
      state.values = { ...state.values, ...patch };
      autosaver.notify();
    };
    return { state, rows, calls, autosaver, edit, release: () => release?.() };
  }

  it("does not save a blank new invoice, however long you wait", async () => {
    const r = rig();
    r.autosaver.notify(); // page load
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.calls).toEqual([]);
    expect(r.rows.size).toBe(0);
  });

  it("waits the full quiet period after the LAST edit before saving", async () => {
    const r = rig();
    r.edit({ buyer: { name: "A" } });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 500);
    r.edit({ buyer: { name: "Ac" } }); // still typing: the clock restarts
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(r.calls).toEqual([]); // 1ms short of 2.5s since the last edit
    await vi.advanceTimersByTimeAsync(1);
    expect(r.calls).toEqual(["insert"]);
    expect(r.rows.get("row-1")?.buyer.name).toBe("Ac");
  });

  it("is a 2.5 second debounce", () => expect(AUTOSAVE_DELAY_MS).toBe(2500));

  it("updates the SAME row on later edits instead of creating new ones", async () => {
    const r = rig();
    r.edit({ buyer: { name: "Acme" } });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    r.edit({ lines: [{ name: "Podcast edit" }] });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    r.edit({ note: "third change" });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(r.calls).toEqual(["insert", "update row-1", "update row-1"]);
    expect(r.rows.size).toBe(1);
    expect(r.rows.get("row-1")).toMatchObject({ buyer: { name: "Acme" }, lines: [{ name: "Podcast edit" }], note: "third change" });
  });

  it("does not save again once the form matches the saved copy", async () => {
    const r = rig();
    r.edit({ buyer: { name: "Acme" } });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 4);
    expect(r.calls).toEqual(["insert"]);
  });

  it("an edit that puts the form back to what is saved cancels the pending save", async () => {
    const r = rig();
    r.edit({ buyer: { name: "Acme" } });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    r.edit({ note: "oops" });
    expect(r.autosaver.pending()).toBe(true);
    r.edit({ note: undefined }); // typed it away again: identical to the saved row
    expect(r.autosaver.pending()).toBe(false);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(r.calls).toEqual(["insert"]);
  });

  it("never saves a sent invoice, however it is edited", async () => {
    const r = rig("sent");
    r.state.values = { id: "row-9", buyer: { name: "Acme" }, lines: [{ name: "A" }] };
    r.state.lastSaved = stable(r.state.values);
    r.edit({ note: "edited after sending" });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 4);
    r.autosaver.flush();
    await vi.advanceTimersByTimeAsync(10);
    expect(r.calls).toEqual([]);
  });

  it("flush saves immediately (tab hidden) instead of waiting for the quiet period", async () => {
    const r = rig();
    r.edit({ buyer: { name: "Acme" } });
    await vi.advanceTimersByTimeAsync(100);
    expect(r.calls).toEqual([]);
    await r.autosaver.flush();
    expect(r.calls).toEqual(["insert"]);
    expect(r.autosaver.pending()).toBe(false);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(r.calls).toEqual(["insert"]); // the old timer did not fire a second save
  });

  it("flush does nothing for a blank invoice or when there is nothing to save", async () => {
    const r = rig();
    await r.autosaver.flush();
    expect(r.calls).toEqual([]);
  });

  it("waits for a save that is already running, then saves the newer edits too (no lost edits, no second row)", async () => {
    (globalThis as { __holdSave?: boolean }).__holdSave = true;
    try {
      const r = rig();
      r.edit({ buyer: { name: "Acme" } });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS); // first save starts and is held open
      expect(r.calls).toEqual(["insert"]);
      r.edit({ note: "typed while saving" });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS); // due, but a save is in flight: must not start another
      expect(r.calls).toEqual(["insert"]);
      (globalThis as { __holdSave?: boolean }).__holdSave = false;
      r.release();
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      expect(r.calls).toEqual(["insert", "update row-1"]);
      expect(r.rows.size).toBe(1);
      expect(r.rows.get("row-1")?.note).toBe("typed while saving");
    } finally {
      (globalThis as { __holdSave?: boolean }).__holdSave = false;
    }
  });

  it("a failing save is silent and does not throw", async () => {
    const state = { values: { ...blank(), buyer: { name: "Acme" } } as Form };
    const a = createDraftAutosaver({
      read: () => ({ status: "draft", values: state.values, lastSaved: "", saving: false }),
      save: async () => {
        throw new Error("network down");
      },
    });
    a.notify();
    await expect(vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS)).resolves.not.toThrow();
  });

  it("cancel stops a pending save", async () => {
    const r = rig();
    r.edit({ buyer: { name: "Acme" } });
    r.autosaver.cancel();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(r.calls).toEqual([]);
  });
});
