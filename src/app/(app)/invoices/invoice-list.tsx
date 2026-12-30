"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as m from "motion/react-m";
import { Ban, BellRing, Copy, Download, Eye, IndianRupee, MoreHorizontal, Pencil, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { StatusPill } from "@/components/invoice/status-pill";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import dynamic from "next/dynamic";
import type { DeletableInvoice } from "@/components/invoice/delete-invoices";
import { changeStatus } from "@/lib/actions/invoice";
import { booted } from "@/components/motion/boot";
import { rowV } from "@/components/motion/primitives";
import { effectiveStatus } from "@/lib/invoice/status";
import { tdsState, TDS_SHORT_LABELS, type TdsState } from "@/lib/invoice/tds";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InvoiceStatus } from "@/types/database";

export type ListInvoice = {
  id: string;
  number: string;
  client: string;
  issueDate: string;
  dueDate: string | null;
  status: InvoiceStatus;
  totalPaise: number;
  receivedPaise: number;
  tdsPaise: number;
  tdsRate: number;
  /** Taxable (GST-exclusive) value — the base TDS is calculated on when recording a payment. */
  taxablePaise: number;
  balancePaise: number;
  currency: string;
  /** How many overdue reminder emails have been sent (0 = none). */
  reminderCount: number;
  /** Date (IST, "YYYY-MM-DD") the last reminder was sent, or null if never. */
  lastRemindedAt: string | null;
};

/** Compact "last reminded" cue shown next to the status pill. */
function ReminderNote({ count, lastAt }: { count: number; lastAt: string | null }) {
  if (count <= 0) return null;
  const label = lastAt
    ? `Reminder ${count}× sent on ${formatDate(lastAt)}`
    : `Reminder ${count}× sent`;
  return (
    <span
      title={label}
      className="flex items-center gap-1 text-[11px] leading-none text-ink-3"
    >
      <BellRing aria-hidden className="size-3.5 shrink-0" />
      <span>Reminded {count}×</span>
      {lastAt && <span className="text-ink-3/80">· {formatDate(lastAt)}</span>}
    </span>
  );
}

// Rarely used, so they are fetched when first opened instead of weighing down every page load.
const DeleteInvoicesDialog = dynamic(() => import("@/components/invoice/delete-invoices").then((m) => m.DeleteInvoicesDialog));
const PayDialog = dynamic(() => import("@/components/invoice/pay-dialog").then((m) => m.PayDialog));
const QuickPreviewDialog = dynamic(() => import("@/components/invoice/quick-preview-dialog").then((m) => m.QuickPreviewDialog));

/** Stagger 30ms when rows first mount, max 8 rows; refetches keep mounted rows still (02 §8). */
// Rows slide in one after another (not on the very first page load, which stays as the server drew it).
const firstLoad = (i: number) =>
  ({
    variants: rowV,
    initial: booted() ? "hidden" : false,
    animate: "show",
    transition: { delay: Math.min(i, 12) * 0.03, duration: 0.3 },
  }) as const;

/** Drafts open straight in the editor; everything else opens the read-only view. */
const openHref = (inv: ListInvoice) => (inv.status === "draft" ? `/invoices/${inv.id}/edit` : `/invoices/${inv.id}`);
const settled = (inv: ListInvoice) => inv.status === "draft" || inv.status === "cancelled";
const STATE_TONE: Record<TdsState, string> = { none: "text-ink-3", pending: "text-warning", accounted: "text-success" };

export function InvoiceList({ invoices }: { invoices: ListInvoice[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<ListInvoice | null>(null);
  const [previewing, setPreviewing] = useState<ListInvoice | null>(null);
  const [shown, setShown] = useState<Record<string, InvoiceStatus>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<DeletableInvoice[] | null>(null);
  const [cancelling, setCancelling] = useState<ListInvoice | null>(null);
  const [lastCancelled, setLastCancelled] = useState("");
  const [cancelPending, startCancel] = useTransition();
  const [, start] = useTransition();

  /** Status change that shows instantly and rolls back if the server refuses. */
  function setStatus(inv: ListInvoice, to: "sent" | "cancelled", done: string) {
    setShown((m) => ({ ...m, [inv.id]: to }));
    start(async () => {
      const r = await changeStatus({ id: inv.id, to });
      if (!r.ok) {
        toast.error(r.error);
        setShown((m) => {
          const n = { ...m };
          delete n[inv.id];
          return n;
        });
        return;
      }
      toast.success(done);
      router.refresh();
    });
  }

  /** Confirmed "Cancel invoice": the dialog stays open, showing a loading state, until the server answers. */
  function confirmCancel() {
    const inv = cancelling;
    if (!inv) return;
    startCancel(async () => {
      const r = await changeStatus({ id: inv.id, to: "cancelled" });
      if (!r.ok) {
        toast.error(r.error);
        return; // keep the dialog open so the user can retry or dismiss it
      }
      setShown((m) => ({ ...m, [inv.id]: "cancelled" }));
      setCancelling(null);
      toast.success(`${inv.number} cancelled`);
      router.refresh();
    });
  }

  const rows = invoices.filter((i) => !hidden.has(i.id)).map((i) => (shown[i.id] ? { ...i, status: shown[i.id] } : i));
  const chosen = rows.filter((r) => selected.has(r.id));
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toDelete = (list: ListInvoice[]) => setDeleting(list.map((i) => ({ id: i.id, number: i.number, status: i.status })));
  const checkbox = (inv: ListInvoice) => (
    <input
      type="checkbox"
      checked={selected.has(inv.id)}
      onChange={() => toggle(inv.id)}
      aria-label={`Select ${inv.number}`}
      className="size-4 shrink-0 cursor-pointer accent-[var(--accent)]"
    />
  );

  const actions = (inv: ListInvoice) => (
    <Menu
      rowAction="more"
      voiceLabel={`More options (three dots) for ${inv.number}`}
      triggerLabel={`Actions for ${inv.number}`}
      triggerClassName={buttonVariants({ variant: "ghost", size: "icon-sm" })}
      trigger={<MoreHorizontal aria-hidden />}
    >
      {inv.status !== "cancelled" && (
        <MenuItem onClick={() => router.push(`/invoices/${inv.id}/edit`)}>
          <Pencil aria-hidden /> Edit
        </MenuItem>
      )}
      <MenuItem onClick={() => router.push(`/invoices/${inv.id}?download=1`)}>
        <Download aria-hidden /> Download PDF
      </MenuItem>
      <MenuItem onClick={() => router.push(`/invoices/new?from=${inv.id}`)}>
        <Copy aria-hidden /> Duplicate
      </MenuItem>
      {inv.status === "draft" && (
        <MenuItem onClick={() => setStatus(inv, "sent", `${inv.number} marked as sent`)}>
          <Send aria-hidden /> Mark as sent
        </MenuItem>
      )}
      {inv.status !== "cancelled" && (
        <MenuItem onClick={() => setPaying(inv)}>
          <IndianRupee aria-hidden /> Record / Edit payment
        </MenuItem>
      )}
      {inv.status !== "draft" && inv.status !== "cancelled" && (
        <>
          <MenuSeparator />
          <MenuItem danger onClick={() => { setLastCancelled(inv.number); setCancelling(inv); }}>
            <Ban aria-hidden /> Cancel invoice
          </MenuItem>
        </>
      )}
      <MenuSeparator />
      <MenuItem danger onClick={() => toDelete([inv])}>
        <Trash2 aria-hidden /> Delete
      </MenuItem>
    </Menu>
  );

  const money = (paise: number, currency: string, className?: string) => (
    <span className={cn("tnum", className)}>{formatMoney(Math.max(0, paise), currency)}</span>
  );

  return (
    <>
      {chosen.length > 0 && (
        <div role="region" aria-label="Selected invoices" className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 shadow-float">
          <p className="text-sm font-medium">{chosen.length} selected</p>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button variant="destructive" size="sm" onClick={() => toDelete(chosen)}>
              <Trash2 aria-hidden /> Delete selected
            </Button>
          </div>
        </div>
      )}

      {/* Desktop table — scrolls sideways on a narrow window instead of squashing */}
      <div className="hidden border-y border-border bg-surface md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <caption className="sr-only">Invoices matching your filters</caption>
            <thead className="sticky top-0 bg-surface-2 text-left text-xs text-ink-3">
              <tr>
                <th className="w-10 py-2.5 pl-4">
                  <input
                    type="checkbox"
                    checked={allChosen}
                    onChange={() => setSelected(allChosen ? new Set() : new Set(rows.map((r) => r.id)))}
                    aria-label="Select all invoices"
                    className="size-4 cursor-pointer accent-[var(--accent)]"
                  />
                </th>
                <th className="px-3 py-2.5 font-medium">Invoice</th>
                <th className="px-3 py-2.5 font-medium">Client</th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                <th className="px-3 py-2.5 text-right font-medium">TDS</th>
                <th className="px-3 py-2.5 text-right font-medium">Received</th>
                <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                <th className="w-28 px-2 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv, i) => {
                const state = tdsState(inv.tdsPaise, inv.status);
                const overdue = effectiveStatus(inv.status, inv.dueDate) === "overdue";
                return (
                  <m.tr key={inv.id} {...firstLoad(i)} data-voice-row={inv.number} data-voice-client={inv.client} whileHover={{ x: 2 }} className={`border-t border-border hover:bg-surface-2/60 ${selected.has(inv.id) ? "bg-accent-soft/50" : ""}`}>
                    <td className="w-10 py-3 pl-4" data-voice-skip>{checkbox(inv)}</td>
                    <td className="px-3 py-3 font-mono text-[0.8125rem] whitespace-nowrap">
                      <Link href={openHref(inv)} data-voice-row-action="open" data-voice-label={`${i === 0 ? "Latest invoice, " : ""}row ${i + 1}: open ${inv.number}, ${inv.client}`} className="hover:text-accent hover:underline">
                        {inv.number}
                      </Link>
                    </td>
                    <td className="max-w-52 truncate px-3 py-3">
                      <Link href={openHref(inv)} data-voice-skip className="hover:text-accent">
                        {inv.client}
                      </Link>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-ink-2">
                      {formatDate(inv.issueDate)}
                      {inv.dueDate && (
                        <span className={cn("block text-[11px]", overdue ? "font-medium text-[#b91c1c] dark:text-[#fca5a5]" : "text-ink-3")}>Due {formatDate(inv.dueDate)}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1.5">
                        <StatusPill status={inv.status} dueDate={inv.dueDate} />
                        <ReminderNote count={inv.reminderCount} lastAt={inv.lastRemindedAt} />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">{money(inv.totalPaise, inv.currency)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      {state === "none" ? (
                        <span className="text-ink-3">—</span>
                      ) : (
                        <>
                          <div className="tnum">{formatMoney(inv.tdsPaise, inv.currency)}</div>
                          <div className={cn("text-[11px]", STATE_TONE[state])}>
                            {inv.tdsRate}% · {TDS_SHORT_LABELS[state]}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">{settled(inv) ? <span className="text-ink-3">—</span> : money(inv.receivedPaise, inv.currency)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      {settled(inv) ? <span className="text-ink-3">—</span> : money(inv.balancePaise, inv.currency, overdue ? "text-danger" : "text-ink-2")}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => setPreviewing(inv)}
                          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                          aria-label="Preview invoice"
                          data-voice-row-action="view"
                          data-voice-label={`View (eye) ${inv.number}, row ${i + 1}`}
                          title="Preview invoice"
                        >
                          <Eye aria-hidden />
                        </button>
                        {inv.status !== "cancelled" && (
                          <Link href={`/invoices/${inv.id}/edit`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label={`Edit ${inv.number}`} data-voice-row-action="edit" data-voice-label={`Edit (pencil) ${inv.number}, row ${i + 1}`} title="Edit">
                            <Pencil aria-hidden />
                          </Link>
                        )}
                        {actions(inv)}
                      </div>
                    </td>
                  </m.tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <ul className="flex flex-col gap-2 md:hidden">
        {rows.map((inv, i) => {
          const state = tdsState(inv.tdsPaise, inv.status);
          const overdue = effectiveStatus(inv.status, inv.dueDate) === "overdue";
          return (
            <m.li key={inv.id} {...firstLoad(i)} data-voice-row={inv.number} data-voice-client={inv.client} className="lift rounded-xl border border-border bg-surface p-3">
              <div className="flex items-start gap-2">
                <div className="pt-1">{checkbox(inv)}</div>
                <Link href={openHref(inv)} data-voice-row-action="open" className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{inv.client}</span>
                    <span className="tnum shrink-0 font-medium">{formatMoney(inv.totalPaise, inv.currency)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs text-ink-3">
                      {inv.number} · {formatDate(inv.issueDate)}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <StatusPill status={inv.status} dueDate={inv.dueDate} />
                      <ReminderNote count={inv.reminderCount} lastAt={inv.lastRemindedAt} />
                    </span>
                  </div>
                </Link>
                <div className="-mt-1 -mr-1">{actions(inv)}</div>
              </div>
              {!settled(inv) && (
                <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2 text-xs">
                  <div>
                    <dt className="text-ink-3">Received</dt>
                    <dd className="tnum mt-0.5">{formatMoney(inv.receivedPaise, inv.currency)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">Balance</dt>
                    <dd className={cn("tnum mt-0.5", overdue ? "text-danger" : "")}>{formatMoney(Math.max(0, inv.balancePaise), inv.currency)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">TDS</dt>
                    <dd className="mt-0.5">
                      {state === "none" ? (
                        <span className="text-ink-3">—</span>
                      ) : (
                        <span className={STATE_TONE[state]}>
                          {formatMoney(inv.tdsPaise, inv.currency)} · {TDS_SHORT_LABELS[state]}
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            </m.li>
          );
        })}
      </ul>

      {previewing && <QuickPreviewDialog key={previewing.id} invoice={previewing} onClose={() => setPreviewing(null)} />}

      {deleting && (
        <DeleteInvoicesDialog
          items={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(ids) => {
            setHidden((h) => new Set([...h, ...ids]));
            setSelected((s) => new Set([...s].filter((id) => !ids.includes(id))));
          }}
          onRestored={(ids) =>
            setHidden((h) => {
              const n = new Set(h);
              ids.forEach((id) => n.delete(id));
              return n;
            })
          }
        />
      )}

      {paying && <PayDialog invoice={paying} onClose={() => setPaying(null)} />}

      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel invoice?"
        description={`Cancel ${lastCancelled}? It keeps its number and gets a CANCELLED mark.`}
        confirmLabel="Cancel invoice"
        pendingLabel="Cancelling…"
        cancelLabel="Keep invoice"
        pending={cancelPending}
        onConfirm={confirmCancel}
      />
    </>
  );
}
