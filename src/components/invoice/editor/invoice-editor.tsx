"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { ArrowLeft, Copy, Download, FileText, Info, LayoutTemplate, MoreHorizontal, Printer, Redo2, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { SectionVariantContext } from "./section";
import { ChipPanels } from "./chip-panels";
import { BillTo, BILL_TO_EXPAND_EVENT } from "./bill-to";
import { DetailsCard } from "./details-card";
import { ItemsTable } from "./items-table";
import { Ticker, TotalsCard } from "./totals-card";
import { PaymentNotes } from "./payment-notes";
import { TemplateSelector } from "./template-selector";
import { ComplianceBadge } from "./compliance-badge";
import { type PaperAssets } from "../preview/invoice-paper";
import { getTemplate, TEMPLATES } from "../templates/registry";
import { ScaledPaper } from "../preview/scaled-paper";
import { qrDataUrl, useQr } from "../preview/use-assets";
import { StatusPill } from "../status-pill";
import { EmailButton } from "../email-button";
import { buyerFormFromClient, calcDocument, emptyLine, formToDocument } from "@/lib/invoice/document";
import { useVoiceActions, useVoiceContext } from "@/lib/voice/use-voice-actions";
import { BUYER_FIELD, applyAddItems, findStateCode, matchClient, pickTargetLine, toInputNumber } from "@/lib/voice/editor-actions";
import { buildPaperModel } from "@/lib/invoice/paper-model";
import { createDraftAutosaver } from "@/lib/invoice/draft-autosave";
import { addDaysISO } from "@/lib/format";
import {
  createEditHistory,
  HISTORY_COMMIT_MS,
  rebaseAfterSave,
  restoreSnapshot,
  stable,
  toHistorySnapshot,
} from "@/lib/invoice/edit-history";
import { applySellerOverride } from "@/lib/invoice/seller-override";
import { complianceChecklist } from "@/lib/invoice/compliance";
import { chargesTax } from "@/lib/invoice/doc-type";
import { saveInvoice, type SaveMode } from "@/lib/actions/invoice";
import { DeleteInvoicesDialog, type DeletableInvoice } from "../delete-invoices";
import type { EmailConfig } from "@/lib/invoice/email";
import type { InvoiceFormValues, LineFormValues } from "@/lib/validation/invoice";
import type { SellerSnapshot } from "@/lib/invoice/types";
import type { ClientRow, InvoiceStatus, ItemRow } from "@/types/database";
import { EXPORT_STATE_CODE, stateLabel } from "@/lib/india/states";
import { ProfileAvatar } from "@/components/profile/profile-avatar";
import { isAvatarRef } from "@/lib/profile/avatar-ref";
import { cn } from "@/lib/utils";

export type EditorProps = {
  initial: InvoiceFormValues;
  seller: SellerSnapshot;
  /** Today's profile as a snapshot, for "Refresh my details from profile". */
  profileSeller: SellerSnapshot;
  status: InvoiceStatus;
  amountPaidPaise: number;
  clients: ClientRow[];
  items: ItemRow[];
  assets: PaperAssets;
  defaultGst: number;
  email: EmailConfig;
  /** The business profile this invoice belongs to (seeds its default avatar). */
  profileId?: string | null;
  /** Rendered under the form for saved invoices (payments). */
  children?: React.ReactNode;
};

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function relativeTime(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : new Date(at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

export function InvoiceEditor({ initial, seller: initialSeller, profileSeller, status: initialStatus, amountPaidPaise, clients, items, assets, defaultGst, email, profileId, children }: EditorProps) {
  const router = useRouter();
  const form = useForm<InvoiceFormValues>({ defaultValues: initial, mode: "onBlur" });
  const { control, getValues, setValue } = form;
  const values = useWatch({ control }) as InvoiceFormValues;
  const preview = useDebounced(values, 150);

  const [seller, setSeller] = useState(initialSeller);
  const [refreshSeller, setRefreshSeller] = useState(false);
  // Signature uploaded in the editor (profile-level, like the logo). Kept in state so the preview,
  // the downloaded PDF and the emailed PDF all use the new image before/without a reload.
  const [signaturePath, setSignaturePath] = useState<string | null>(initialSeller.signature_path ?? null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(assets.signatureUrl ?? null);
  const [deleting, setDeleting] = useState<DeletableInvoice[] | null>(null);
  const [id, setId] = useState(initial.id);
  const [status, setStatus] = useState<InvoiceStatus>(initialStatus);
  const [savedAt, setSavedAt] = useState<number | null>(() => (initial.id ? Date.now() : null));
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const lastSaved = useRef(stable(initial));
  const posTouched = useRef(!!initial.place_of_supply_code && !!initial.id);
  const savingRef = useRef(false);

  // Undo / redo: one in-memory stack of whole-form snapshots (never the row id).
  const [history] = useState(() => createEditHistory(toHistorySnapshot(initial)));
  useSyncExternalStore(history.subscribe, history.getVersion, history.getVersion); // re-render when the stack changes
  const canUndo = history.canUndo();
  const canRedo = history.canRedo();

  // eslint-disable-next-line react-hooks/refs -- compare against the last saved snapshot on every render
  const dirty = stable(values) !== lastSaved.current;

  const effectiveSeller = useMemo(
    () => applySellerOverride(seller, values.seller_override, values.template_id),
    [seller, values.seller_override, values.template_id],
  );

  const doc = useMemo(() => formToDocument(preview, effectiveSeller, { status, amountPaidPaise }), [preview, effectiveSeller, status, amountPaidPaise]);
  const calc = useMemo(() => calcDocument(doc), [doc]);
  const model = useMemo(() => buildPaperModel(doc, calc), [doc, calc]);
  const qr = useQr(model.payment.upiText);
  const fileAssets = useMemo(() => ({ ...assets, signatureUrl }), [assets, signatureUrl]);
  const paperAssets = useMemo(() => ({ ...fileAssets, qrDataUrl: qr }), [fileAssets, qr]);
  const checklist = useMemo(
    () =>
      complianceChecklist({
        docType: doc.doc_type,
        invoiceNumber: doc.invoice_number,
        issueDate: doc.issue_date,
        dueDate: doc.due_date,
        placeOfSupplyCode: doc.place_of_supply_code,
        seller: doc.seller,
        buyer: doc.buyer,
        lines: doc.lines,
        taxablePaise: calc.taxable,
      }),
    [doc, calc],
  );
  const canTax = chargesTax(values.doc_type, seller.gst_status);

  // ─── Saving ────────────────────────────────────────────────────────────────
  const doSave = useCallback(
    async (mode: SaveMode): Promise<boolean> => {
      savingRef.current = true;
      setSaving(true);
      const snapshot = getValues();
      try {
        const res = await saveInvoice({ ...snapshot, id: snapshot.id ?? id }, mode, { refreshSeller });
        if (!res.ok) {
          if (res.field === "invoice_number") setNumberError(res.error); // shown inline under the field
          // A background save never pops anything up; only an explicit Save / Send reports errors.
          if (mode !== "autosave") toast.error(res.error);
          return false;
        }
        setNumberError(null);
        const patched = { ...snapshot, id: res.id, invoice_number: res.invoice_number, auto_number: false, client_id: res.client_id };
        if (!id) window.history.replaceState(null, "", `/invoices/${res.id}/edit`);
        setRefreshSeller(false);
        setId(res.id);
        // Write the server's values back ONLY into fields the user has not touched since this save
        // started. A background save finishing must never overwrite what is being typed or picked now.
        const live = getValues();
        if (live.id !== res.id) setValue("id", res.id);
        if (live.auto_number === snapshot.auto_number && live.auto_number !== false) setValue("auto_number", false);
        if (live.invoice_number === snapshot.invoice_number && live.invoice_number !== res.invoice_number) setValue("invoice_number", res.invoice_number);
        if ((live.client_id ?? null) === (snapshot.client_id ?? null) && (live.client_id ?? null) !== (res.client_id ?? null)) setValue("client_id", res.client_id);
        // Older undo steps still carry the proposed number / unlinked client: carry the assigned ones in.
        history.map((s) =>
          rebaseAfterSave(s, {
            clientIdBefore: snapshot.client_id ?? null,
            clientIdAfter: res.client_id ?? null,
            buyerName: snapshot.buyer?.name ?? "",
            invoiceNumber: res.invoice_number,
          }),
        );
        // Anything typed while the save was in flight stays dirty.
        lastSaved.current = stable(patched);
        setStatus(res.status);
        setSavedAt(Date.now());
        if (mode === "save") toast.success(`Saved ${res.invoice_number}`);
        if (mode === "send") toast.success(`${res.invoice_number} marked as sent`);
        return true;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [getValues, id, setValue, refreshSeller, history],
  );

  /** One save at a time. Autosave skips if one is running; Save / Email wait for it, then run (so a click never silently does nothing). */
  const inflight = useRef<Promise<boolean> | null>(null);
  const save = useCallback(
    (mode: SaveMode): Promise<boolean> => {
      if (mode === "autosave" && savingRef.current) return Promise.resolve(false);
      const prev = inflight.current;
      const run = (async () => {
        if (prev) await prev.catch(() => false);
        return doSave(mode);
      })();
      inflight.current = run;
      return run;
    },
    [doSave],
  );

  // Keeps the "Saved 3 min ago" label ticking.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // ─── Silent draft auto-save ────────────────────────────────────────────────
  // Drafts only (the rules live in lib/invoice/draft-autosave): saved ~2.5s after the last edit into the
  // same row, flushed when the tab is hidden, never for sent / paid / cancelled invoices, never for a
  // blank new invoice. No toast, no refresh; only the status text changes.
  const live = useRef({ save, status });
  useEffect(() => {
    live.current = { save, status };
  });
  const autosaver = useRef<ReturnType<typeof createDraftAutosaver> | null>(null);
  useEffect(() => {
    const a = createDraftAutosaver({
      read: () => ({ status: live.current.status, values: getValues(), lastSaved: lastSaved.current, saving: savingRef.current }),
      save: () => live.current.save("autosave"),
    });
    autosaver.current = a;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void a.flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      a.cancel();
      autosaver.current = null;
    };
  }, [getValues]);
  // Every edit (and every undo / redo, which is an edit) restarts the quiet period.
  useEffect(() => {
    autosaver.current?.notify();
  }, [values, status]);

  // ─── Undo / redo ───────────────────────────────────────────────────────────
  // A burst of typing becomes one step: the form is recorded once it has been still for a moment.
  useEffect(() => {
    const t = setTimeout(() => history.record(toHistorySnapshot(getValues())), HISTORY_COMMIT_MS);
    return () => clearTimeout(t);
  }, [values, history, getValues]);

  const applySnapshot = useCallback(
    (snapshot: ReturnType<typeof toHistorySnapshot<InvoiceFormValues>> | null) => {
      if (!snapshot) return;
      form.reset(restoreSnapshot(snapshot, getValues()) as InvoiceFormValues);
      // The form normalises what it is given (an unset field comes back as ""). Make what it actually
      // became the current step, so the watcher doesn't read the difference as a new edit and wipe Redo.
      history.settle(toHistorySnapshot(getValues()));
    },
    [form, getValues, history],
  );
  const undo = useCallback(() => {
    history.record(toHistorySnapshot(getValues())); // commit whatever was just typed, so it is undone too
    applySnapshot(history.undo());
  }, [history, getValues, applySnapshot]);
  const redo = useCallback(() => {
    history.record(toHistorySnapshot(getValues()));
    applySnapshot(history.redo());
  }, [history, getValues, applySnapshot]);

  // ─── PDF ───────────────────────────────────────────────────────────────────
  const download = useCallback(async () => {
    setDownloading(true);
    try {
      // Flush unsaved edits first so the file matches what is stored (and what reopening shows).
      if (inflight.current) await inflight.current.catch(() => false);
      const pending = getValues();
      const meaningful = !!pending.buyer?.name?.trim() || pending.lines.some((l) => l.name?.trim());
      if (meaningful && stable(pending) !== lastSaved.current) {
        const ok = await save(status === "draft" ? "autosave" : "save");
        if (!ok) {
          toast.error("Couldn't save your latest changes, so the PDF wasn't downloaded. Fix the highlighted field and try again.");
          return;
        }
      }
      // Same seller merge as the live preview, so Proforma Corporate overrides reach the PDF.
      const v = getValues();
      const d = formToDocument(v, applySellerOverride(seller, v.seller_override, v.template_id), { status, amountPaidPaise });
      const m = buildPaperModel(d, calcDocument(d));
      const qrUrl = m.payment.upiText ? await qrDataUrl(m.payment.upiText) : null;
      const { downloadInvoicePdf, pdfFileName } = await import("../pdf/download");
      await downloadInvoicePdf(m, { ...fileAssets, qrDataUrl: qrUrl }, pdfFileName(d.invoice_number, d.buyer.name), d.template_id);
    } catch (e) {
      const reason = e instanceof Error && e.message ? ` (${e.message})` : "";
      toast.error(`Couldn't create the PDF${reason}. Try the print view instead.`);
      console.error(e);
    } finally {
      setDownloading(false);
    }
  }, [getValues, save, seller, status, amountPaidPaise, fileAssets]);

  /**
   * Saves pending edits first (the same rule as Download), so Duplicate and Print view act on what is on
   * screen, not on an older saved copy. Returns false when the save failed or there is nothing saved yet.
   */
  const flushPending = useCallback(async (): Promise<boolean> => {
    if (inflight.current) await inflight.current.catch(() => false);
    const pending = getValues();
    const meaningful = !!pending.buyer?.name?.trim() || pending.lines.some((l) => l.name?.trim());
    if (!meaningful || stable(pending) === lastSaved.current) return true;
    // Same mode choice as Download: a draft is autosaved (no client / item-library side effects), anything
    // issued needs an explicit save. An autosave is skipped if one is already running, so if that happens
    // wait for it and look again before calling it a failure.
    const mode = status === "draft" ? "autosave" : "save";
    if (await save(mode)) return true;
    if (inflight.current) await inflight.current.catch(() => false);
    return stable(getValues()) === lastSaved.current;
  }, [getValues, save, status]);

  const [menuBusy, setMenuBusy] = useState<null | "duplicate" | "print">(null);

  /** Duplicate: flush edits, then open the new draft copy in the editor (same UX as before). */
  const duplicateInvoice = useCallback(async () => {
    if (!id || menuBusy) return;
    setMenuBusy("duplicate");
    const t = toast.loading("Duplicating…");
    try {
      if (!(await flushPending())) {
        toast.error("Couldn't save your latest changes, so the invoice wasn't duplicated.", { id: t });
        return;
      }
      toast.dismiss(t);
      router.push(`/invoices/new?from=${id}`);
    } catch (e) {
      toast.error("Couldn't duplicate the invoice. Please try again.", { id: t });
      console.error(e);
    } finally {
      setMenuBusy(null);
    }
  }, [id, menuBusy, flushPending, router]);

  /**
   * Print view: the tab is opened synchronously inside the click (so a popup blocker can't stop it),
   * then pointed at the print page once pending edits are saved, so it shows what is on screen.
   * If the browser still refuses the window, fall back to navigating this tab.
   */
  const printInvoice = useCallback(async () => {
    if (!id || menuBusy) return;
    setMenuBusy("print");
    const url = `/invoices/${id}/print`;
    const win = window.open("", "_blank");
    const t = toast.loading("Opening print view…");
    try {
      const saved = await flushPending();
      toast.dismiss(t);
      if (!saved) toast.error("Couldn't save your latest changes. The print view shows the last saved copy.");
      if (win && !win.closed) win.location.href = url;
      else router.push(url);
    } catch (e) {
      toast.dismiss(t);
      if (win && !win.closed) win.close();
      toast.error("Couldn't open the print view. Please try again.");
      console.error(e);
    } finally {
      setMenuBusy(null);
    }
  }, [id, menuBusy, flushPending, router]);

  // Opened from the list's "Download PDF" (?download=1).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("download") !== "1") return;
    url.searchParams.delete("download");
    window.history.replaceState(null, "", url.pathname + url.search);
    const t = setTimeout(() => void download(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // ─── Keyboard + unsaved-changes guard ──────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        void save("save");
      } else if (k === "p") {
        e.preventDefault();
        void download();
      } else if (k === "z" || k === "y") {
        // Dialogs and the search box keep the browser's own undo for their text.
        if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"], [cmdk-root]')) return;
        e.preventDefault();
        if (k === "y" || e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, download, undo, redo]);

  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || e.defaultPrevented || !a.href || a.href.startsWith("blob:")) return;
      if (!window.confirm("You have unsaved changes. Leave without saving?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  // Place of supply follows the client's state until the user picks one.
  const onClientState = useCallback(
    (code: string) => {
      if (!posTouched.current && code) setValue("place_of_supply_code", code, { shouldDirty: true });
    },
    [setValue],
  );

  // ─── Voice commands (experimental) ─────────────────────────────────────────
  const activeLine = useRef(-1);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const m = /^line-(\d+)-/.exec((e.target as HTMLElement | null)?.id ?? "");
      if (m) activeLine.current = Number(m[1]);
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  useVoiceContext(() => ({
    activeIndex: activeLine.current,
    savedClients: clients.map((c) => c.name),
    items: (getValues("lines") as LineFormValues[]).map((l, index) => ({ index, name: l.name ?? "", qty: l.quantity ?? "", rate: l.rate ?? "" })),
  }));

  useVoiceActions((action) => {
    switch (action.type) {
      case "add_items": {
        const r = applyAddItems(getValues("lines") as LineFormValues[], action.names, () => emptyLine(canTax ? defaultGst : 0));
        setValue("lines", r.lines, { shouldDirty: true });
        activeLine.current = r.lastIndex;
        return `Added ${action.names.length} item${action.names.length === 1 ? "" : "s"}`;
      }
      case "set_rate":
      case "set_quantity": {
        const lines = getValues("lines") as LineFormValues[];
        const i = action.index ?? pickTargetLine(lines, activeLine.current);
        if (i < 0 || i >= lines.length) return action.index == null ? "No line item" : `No item ${action.index + 1}`;
        const isRate = action.type === "set_rate";
        setValue(`lines.${i}.${isRate ? "rate" : "quantity"}`, toInputNumber(isRate ? action.rate : action.quantity), { shouldDirty: true });
        return isRate ? `Rate ${toInputNumber(action.rate)}` : `Quantity ${toInputNumber(action.quantity)}`;
      }
      case "delete_item": {
        const lines = getValues("lines") as LineFormValues[];
        const i = action.index === -1 ? lines.length - 1 : action.index;
        if (i < 0 || i >= lines.length) return `No item ${i + 1}`;
        const rest = lines.filter((_, n) => n !== i);
        setValue("lines", rest.length ? rest : [emptyLine(canTax ? defaultGst : 0)], { shouldDirty: true });
        activeLine.current = -1;
        return `Deleted item ${i + 1}`;
      }
      case "set_client": {
        if (action.custom) {
          setValue("buyer.name", action.name, { shouldDirty: true });
          setValue("client_id", null, { shouldDirty: true });
          return `Client name: ${action.name}`;
        }
        const c = matchClient(clients, action.name);
        const b = c ? buyerFormFromClient(c) : { ...buyerFormFromClient(null), name: action.name };
        setValue("buyer", b, { shouldDirty: true });
        setValue("client_id", c?.id ?? null, { shouldDirty: true });
        onClientState(b.client_type === "overseas" ? EXPORT_STATE_CODE : (b.state_code ?? ""));
        return `Client ${b.name}`;
      }
      case "save":
        void save("save");
        return "Saving";
      case "download":
        void download();
        return "Downloading PDF";
      case "undo":
        undo();
        return "Undo";
      case "redo":
        redo();
        return "Redo";
      case "set_template": {
        setValue("template_id", action.id, { shouldDirty: true, shouldTouch: true });
        return `Template ${getTemplate(action.id).name}`;
      }
      case "set_due": {
        const issue = getValues("issue_date");
        if (!issue) return "Set an issue date first";
        setValue("due_date", addDaysISO(issue, action.days), { shouldDirty: true });
        return action.days === 0 ? "Due on receipt" : `Due in ${action.days} days`;
      }
      case "set_field": {
        if (action.field === "state") {
          const code = findStateCode(action.value);
          if (!code) return `Unknown state ${action.value}`;
          setValue("buyer.state_code", code, { shouldDirty: true });
          onClientState(code);
          return `State ${stateLabel(code)}`;
        }
        setValue(`buyer.${BUYER_FIELD[action.field]}`, action.value, { shouldDirty: true });
        return `${action.field.replace("_", " ")} ${action.value}`;
      }      case "toggle_proforma": {
        const cur = Boolean(getValues("is_proforma"));
        const next = action.value ?? !cur;
        setValue("is_proforma", next, { shouldDirty: true });
        if (next) setValue("template_id", "proforma-corporate", { shouldDirty: true });
        else if (getValues("template_id") === "proforma-corporate") setValue("template_id", "default", { shouldDirty: true });
        return next ? "Proforma on" : "Proforma off";
      }
    }
  });
  /** Email: save first (marks a draft as sent), then hand the saved invoice over. */
  const prepareEmail = useCallback(async () => {
    if (!(await save("send"))) return null;
    const v = getValues();
    if (!v.id) return null;
    return {
      invoiceId: v.id,
      doc: formToDocument(v, seller, { status: status === "draft" ? "sent" : status, amountPaidPaise }),
    };
  }, [save, getValues, seller, status, amountPaidPaise]);



  const isProformaLike = Boolean(values.is_proforma) || values.template_id === "proforma-corporate";

  const savedLabel = saving ? "Saving…" : dirty ? (id ? "Unsaved changes" : "Not saved yet") : savedAt ? `Saved ${relativeTime(savedAt, now)}` : "";

  const actions = (
    <div className="flex items-center gap-2">
      <div className="flex items-center" role="group" aria-label="Undo and redo">
        <Button variant="ghost" size="icon" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
          <Undo2 aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
          <Redo2 aria-hidden />
        </Button>
      </div>
      <ComplianceBadge
        items={checklist}
        onOpenSection={(f) => {
          if (f.startsWith("seller")) document.getElementById("from")?.scrollIntoView({ behavior: "smooth", block: "center" });
          if (f.startsWith("buyer")) document.dispatchEvent(new Event(BILL_TO_EXPAND_EVENT));
        }}
      />
      <Menu
        triggerLabel="More actions"
        voiceLabel="More actions, three-dot menu left of Download"
        triggerClassName={buttonVariants({ variant: "ghost", size: "icon" })}
        trigger={<MoreHorizontal aria-hidden />}
      >
        {id && (
          <MenuItem disabled={menuBusy !== null} onClick={() => void duplicateInvoice()}>
            <Copy aria-hidden /> {menuBusy === "duplicate" ? "Duplicating…" : "Duplicate"}
          </MenuItem>
        )}
        {id && (
          <MenuItem disabled={menuBusy !== null} onClick={() => void printInvoice()}>
            <Printer aria-hidden /> {menuBusy === "print" ? "Opening…" : "Print view"}
          </MenuItem>
        )}
        {id && (
          <>
            <MenuSeparator />
            <MenuItem danger onClick={() => setDeleting([{ id, number: values.invoice_number || "this invoice", status }])}>
              <Trash2 aria-hidden /> Delete
            </MenuItem>
          </>
        )}
      </Menu>
    </div>
  );

  const viewTabs = (
    <div className="mt-3 lg:hidden">
    <div role="tablist" aria-label="Editor view" className="grid grid-cols-2 rounded-lg bg-surface-2 p-1 lg:hidden">
      {(["edit", "preview"] as const).map((v) => (
        <button
          key={v}
          role="tab"
          type="button"
          aria-selected={view === v}
          onClick={() => setView(v)}
          className={cn("h-9 rounded-md text-sm capitalize", view === v ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-2")}
        >
          {v}
        </button>
      ))}
    </div>
    </div>
  );

  return (
    <FormProvider {...form}>
      <div className="lg:grid lg:grid-cols-[45fr_55fr] lg:items-stretch">
        {/* ── Form column ── */}
        <div className={cn("min-w-0 bg-bg pb-12 lg:min-h-dvh lg:flex lg:flex-col lg:justify-between", view === "preview" && "hidden lg:block")}>
          <div className="glass sticky top-0 z-20 border-x-0 border-t-0 px-4 pt-11 pb-3 md:px-6">
            <div className="flex items-center gap-3">
              <Link href={id ? `/invoices/${id}` : "/invoices"} className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "press")} aria-label={id ? "Back to invoice" : "Back to invoices"}>
                <ArrowLeft aria-hidden />
              </Link>
              <div className="min-w-0 flex-1">
                <h1 className="truncate font-mono text-[1rem] font-medium tracking-tight">{values.invoice_number || "New invoice"}</h1>
                <div className="mt-0.5 flex min-w-0 items-center gap-2">
                  <StatusPill status={status} dueDate={values.due_date || null} />
                  <p className="truncate text-caption" aria-live="polite">
                    {savedLabel}
                  </p>
                </div>
              </div>
              <div className="lg:hidden">{actions}</div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <TemplatePills open={templatesOpen} onToggleAll={() => setTemplatesOpen((o) => !o)} />
              <div className="ml-auto hidden items-center gap-2 lg:flex">
                {actions}
                <Button variant="secondary" className="press" onClick={download} disabled={downloading}>
                  <Download aria-hidden /> {downloading ? "Preparing…" : "Download"}
                </Button>
                <EmailButton prepare={prepareEmail} config={email} assets={fileAssets} />
                <Button className="press" onClick={() => void save("save")} disabled={saving}>
                  Save
                </Button>
              </div>
            </div>
            {/* Only mounted while open: a collapsed copy would still stretch the page under the sticky bar. */}
            {templatesOpen && (
              <div className="rise-in mt-3 max-h-[55vh] overflow-y-auto" data-lenis-prevent data-voice-scroll>
                <TemplateSelector />
              </div>
            )}
            {viewTabs}
          </div>

          {id && (status === "sent" || status === "paid" || status === "partially_paid") && (
            <p role="note" className="mx-4 mt-4 flex items-start gap-2.5 rounded-lg bg-info/10 px-3.5 py-3 text-sm text-ink-2 md:mx-6">
              <Info className="mt-0.5 size-4 shrink-0 stroke-[1.5] text-info" aria-hidden />
              This invoice was already sent. Saving will update it, so send the new PDF to your client.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save("save");
            }}
            className="flex flex-col gap-4 px-4 pt-5 pb-32 md:px-6 lg:pb-16"
            noValidate
          >
            <SectionVariantContext.Provider value="card">
              {/* Invoice meta strip: type, number, dates (and PI No. / reference date on a proforma) */}
              <div className="rise-in" style={{ ["--i" as string]: 0 }}>
                <DetailsCard
                  part="meta"
                  gstStatus={seller.gst_status ?? "unregistered"}
                  numberError={numberError}
                  isNew={!id}
                  onPlaceOfSupplyTouched={() => {
                    posTouched.current = true;
                  }}
                />
              </div>

              {/* Proforma Corporate: every proforma field and per-invoice override, right under the details */}
              {isProformaLike && (
                <div className="rise-in">
                  <DetailsCard
                    part="proforma"
                    gstStatus={seller.gst_status ?? "unregistered"}
                    isNew={!id}
                    onPlaceOfSupplyTouched={() => {
                      posTouched.current = true;
                    }}
                  />
                </div>
              )}

              {/* From: one full-width row */}
              <section
                id="from"
                className="rise-in flex scroll-mt-28 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-surface px-4 py-3.5 md:px-5"
                style={{ ["--i" as string]: 1 }}
              >
                <ProfileAvatar
                  size={40}
                  profile={{
                    id: profileId,
                    businessName: effectiveSeller.business_name,
                    logoUrl: isAvatarRef(seller.logo_path) ? seller.logo_path : (assets.logoUrl ?? null),
                  }}
                />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex min-w-0 items-baseline gap-2">
                    <span className="shrink-0 text-[11px] font-semibold tracking-[0.14em] text-ink-3 uppercase">From</span>
                    <span className="truncate font-medium text-ink">{effectiveSeller.business_name || "Your business name"}</span>
                  </p>
                  <p className="truncate text-ink-3">
                    {[
                      [seller.address_line1, seller.city, seller.pincode].filter(Boolean).join(", ") || "No address yet",
                      seller.state_code && stateLabel(seller.state_code),
                      seller.gstin ? `GSTIN ${seller.gstin}` : seller.pan ? `PAN ${seller.pan}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {status === "draft" ? (
                  <Link href="/settings" className="shrink-0 text-xs font-medium text-accent hover:underline">
                    Edit in Settings
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
                    onClick={() => {
                      setSeller(profileSeller);
                      setRefreshSeller(true);
                      toast.success("Details refreshed from your profile. Save to keep them.");
                    }}
                  >
                    <RefreshCw className="size-3 stroke-[1.5]" aria-hidden /> Refresh from profile
                  </button>
                )}
              </section>

              {/* Bill to: full width under From */}
              <div className="rise-in" style={{ ["--i" as string]: 2 }}>
                <BillTo clients={clients} taxInvoice={values.doc_type === "tax_invoice"} onClientState={onClientState} />
              </div>
              {/* Items, always open, with the running summary right under it */}
              <div className="rise-in" style={{ ["--i" as string]: 3 }}>
                <ItemsTable items={items} canTax={canTax} calc={calc} defaultGst={canTax ? defaultGst : 0} />
                <dl className="mt-2 flex flex-col gap-1 rounded-2xl border border-border bg-surface px-4 py-3 text-sm md:px-5" aria-label="Invoice summary">
                  {model.totals.map((t) => (
                    <div
                      key={t.label}
                      className={cn("flex items-baseline justify-between gap-4", t.rule && "mt-1 border-t border-border pt-2 text-[0.9375rem] font-semibold text-ink")}
                    >
                      <dt className={t.rule ? "" : "text-ink-3"}>{t.label}</dt>
                      <dd className={cn("font-mono tnum", t.accent && "text-accent")}>{t.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </SectionVariantContext.Provider>

            <div className="rise-in" style={{ ["--i" as string]: 4 }}>
              <ChipPanels
                panels={[
                  {
                    id: "tax",
                    label: "Tax & Round-off",
                    content: (
                      <div className="flex flex-col gap-5">
                        <DetailsCard
                          part="tax"
                          gstStatus={seller.gst_status ?? "unregistered"}
                          isNew={!id}
                          onPlaceOfSupplyTouched={() => {
                            posTouched.current = true;
                          }}
                        />
                        <TotalsCard model={model} calc={calc} currency={values.currency ?? "INR"} />
                      </div>
                    ),
                  },
                  {
                    id: "payment",
                    label: "Bank, UPI & Signature",
                    content: (
                      <PaymentNotes
                        part="payment"
                        seller={seller}
                        signatureUserId={email.userId}
                        signaturePath={signaturePath}
                        signatureUrl={signatureUrl}
                        onSignatureChange={(next) => {
                          setSignaturePath(next.path);
                          setSignatureUrl(next.url);
                        }}
                      />
                    ),
                  },
                  {
                    id: "notes",
                    label: "Notes & Terms",
                    content: (
                      <PaymentNotes
                        part="notes"
                        seller={seller}
                        signatureUserId={email.userId}
                        signaturePath={signaturePath}
                        signatureUrl={signatureUrl}
                        onSignatureChange={(next) => {
                          setSignaturePath(next.path);
                          setSignatureUrl(next.url);
                        }}
                      />
                    ),
                  },
                  {
                    id: "ship",
                    label: "Different Delivery Address",
                    content: (
                      <DetailsCard
                        part="ship"
                        gstStatus={seller.gst_status ?? "unregistered"}
                        isNew={!id}
                        onPlaceOfSupplyTouched={() => {
                          posTouched.current = true;
                        }}
                      />
                    ),
                  },
                ]}
              />
            </div>
            {children}
          </form>
        </div>

        {/* ── Preview column ── */}
        <div
          data-lenis-prevent
          className={cn("min-w-0 bg-surface-2 lg:min-h-dvh lg:border-l lg:border-border", view === "edit" && "hidden lg:block")}
        >
          <div className="lg:sticky lg:top-0">
          <div className="sticky top-0 z-20 border-b border-border bg-bg/95 px-4 pt-11 pb-3 backdrop-blur lg:hidden">{viewTabs}</div>
          <div className="px-4 pt-4 pb-32 md:px-8 lg:pt-8 lg:pb-12">
            <p className="sr-only" aria-live="polite">
              Preview total {model.totals.find((t) => t.rule)?.value}
            </p>
            <ScaledPaper>
              
              {(() => {
                const PreviewTemplate = getTemplate(values.template_id || "default").preview;
                return <PreviewTemplate model={model} assets={paperAssets} highlight />;
              })()}

            </ScaledPaper>
          </div>
          </div>
        </div>
      </div>

      <DeleteInvoicesDialog
        items={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          lastSaved.current = stable(getValues()); // nothing left to lose: skip the unsaved-changes prompt
          router.push("/invoices");
        }}
      />

      {/* ── Mobile sticky action bar ── */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-surface px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-caption">Total</p>
          <p className="truncate font-heading text-[1.0625rem] font-semibold">
            <Ticker paise={calc.total} currency={values.currency ?? "INR"} />
          </p>
        </div>
        <Button variant="secondary" size="lg" onClick={download} disabled={downloading} aria-label="Download PDF">
          <Download aria-hidden />
        </Button>
        <EmailButton prepare={prepareEmail} config={email} assets={fileAssets} compact />
        <Button size="lg" onClick={() => void save("save")} disabled={saving}>
          <FileText aria-hidden /> Save
        </Button>
      </div>
    </FormProvider>
  );
}

/** Quick template + proforma pills for the editor's top bar. "All templates" opens the full gallery inline. */
function TemplatePills({ open, onToggleAll }: { open: boolean; onToggleAll: () => void }) {
  const { control, setValue } = useFormContext<InvoiceFormValues>();
  const [templateId, isProforma] = useWatch({ control, name: ["template_id", "is_proforma"] });
  const current = templateId || "default";
  const quick = [
    { id: "default", label: "Classic" },
    { id: "proforma-corporate", label: "Proforma Corporate" },
  ];
  const pill = (on: boolean) =>
    cn(
      "press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-[background-color,border-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
      on ? "border-ink bg-ink text-bg" : "border-border bg-surface/70 text-ink-2 hover:border-border-strong hover:text-ink",
    );
  const otherName = !quick.some((q) => q.id === current) ? TEMPLATES.find((t) => t.id === current)?.name : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Template">
      {quick.map((q) => (
        <button
          key={q.id}
          type="button"
          aria-pressed={current === q.id}
          className={pill(current === q.id)}
          onClick={() => {
            setValue("template_id", q.id, { shouldDirty: true, shouldTouch: true });
            setValue("is_proforma", q.id === "proforma-corporate", { shouldDirty: true });
          }}
        >
          {q.label}
        </button>
      ))}
      {otherName && (
        <span className={pill(true)} aria-current="true">
          {otherName}
        </span>
      )}
      <button
        type="button"
        aria-expanded={open}
        className={pill(open)}
        data-voice-kind="section_panel"
        data-voice-panel="templates"
        data-voice-label="All templates"
        onClick={(e) => {
          e.currentTarget.dataset.openedAt = String(Date.now());
          onToggleAll();
        }}
      >
        <LayoutTemplate className="size-3.5 stroke-[1.75]" aria-hidden /> All templates
      </button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <button
        type="button"
        aria-pressed={Boolean(isProforma)}
        className={cn(pill(false), isProforma && "border-transparent bg-lime text-on-lime hover:text-on-lime")}
        onClick={() => {
          const next = !isProforma;
          setValue("is_proforma", next, { shouldDirty: true });
          if (next) setValue("template_id", "proforma-corporate", { shouldDirty: true });
          else if (templateId === "proforma-corporate") setValue("template_id", "default", { shouldDirty: true });
        }}
      >
        Proforma {isProforma ? "on" : "off"}
      </button>
    </div>
  );
}