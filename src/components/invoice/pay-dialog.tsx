"use client";

// "Record / Edit payment" from the invoice list. Loaded only when opened.
// Shows Invoice total, Currently received and Balance due; lists recorded payments (each removable);
// records a full or part payment; and can correct the total received in one step.

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { PaymentForm, METHODS } from "./payments-panel";
import { deletePayment, getInvoicePayments, setReceivedAmount, type PaymentSummary } from "@/lib/actions/invoice";
import { formatDate, formatMoney, paiseToInput, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";

export function PayDialog({
  invoice,
  onClose,
}: {
  invoice: { id: string; number: string; balancePaise: number; taxablePaise: number };
  onClose: () => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<PaymentSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [target, setTarget] = useState("");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [pending, start] = useTransition();

  const apply = useCallback((r: Awaited<ReturnType<typeof getInvoicePayments>>) => {
    if (!r.ok) return setLoadError(r.error);
    setLoadError(null);
    setData(r);
    setTarget(paiseToInput(r.invoice.receivedPaise));
  }, []);
  const load = useCallback(async () => apply(await getInvoicePayments(invoice.id)), [apply, invoice.id]);

  useEffect(() => {
    let alive = true;
    getInvoicePayments(invoice.id).then((r) => {
      if (alive) apply(r);
    });
    return () => {
      alive = false;
    };
  }, [apply, invoice.id]);

  const changed = async (message: string) => {
    toast.success(message);
    router.refresh();
    await load();
  };

  function remove(id: string) {
    start(async () => {
      const r = await deletePayment(id);
      if (!r.ok) return void toast.error(r.error);
      await changed("Payment removed");
    });
  }

  function saveAdjustment(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await setReceivedAmount({ invoice_id: invoice.id, amount: target, paid_on: paidOn });
      if (!r.ok) return void toast.error(r.error);
      setAdjusting(false);
      await changed("Received amount updated");
    });
  }

  const inv = data?.invoice;
  const payable = inv ? inv.totalPaise - inv.tdsPaise : 0;
  const balance = inv ? Math.max(0, payable - inv.receivedPaise) : invoice.balancePaise;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Payment for ${invoice.number}`} description="Record a full or part payment, or correct what was received.">
      {loadError && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {loadError}
        </p>
      )}
      {!data && !loadError && <p className="py-6 text-center text-sm text-ink-3">Loading…</p>}
      {inv && (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border px-3 py-2.5 text-sm">
            <div>
              <dt className="text-caption">Invoice total</dt>
              <dd className="tnum font-medium">{formatMoney(inv.totalPaise)}</dd>
            </div>
            <div>
              <dt className="text-caption">Currently received</dt>
              <dd className="tnum font-medium text-success">{formatMoney(inv.receivedPaise)}</dd>
            </div>
            <div>
              <dt className="text-caption">Balance due</dt>
              <dd className={cn("tnum font-medium", balance > 0 ? "text-accent" : "text-success")}>{formatMoney(balance)}</dd>
            </div>
            {inv.tdsPaise > 0 && (
              <p className="col-span-3 text-xs text-ink-3">Includes {formatMoney(inv.tdsPaise)} TDS withheld by the client.</p>
            )}
          </dl>

          {data.payments.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="tnum font-medium">{formatMoney(p.amount_paise)}</span>
                  {p.tds_paise > 0 && <span className="tnum rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-ink-2">TDS {formatMoney(p.tds_paise)}</span>}
                  <span className="min-w-0 flex-1 truncate text-ink-3">
                    {formatDate(p.paid_on)} · {METHODS.find((m) => m.value === p.method)?.label ?? "—"}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(p.id)}
                    disabled={pending}
                    className="grid size-8 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-danger"
                    aria-label={`Remove payment of ${formatMoney(p.amount_paise)}`}
                  >
                    <Trash2 className="size-4 stroke-[1.5]" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {adjusting ? (
            <form onSubmit={saveAdjustment} className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <p className="text-sm font-medium">Correct total received</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Total received (₹)" htmlFor="adj-amount" helper="Enter 0 to clear all payments.">
                  <Input id="adj-amount" inputMode="decimal" className="tnum" value={target} onChange={(e) => setTarget(e.target.value)} autoFocus />
                </Field>
                <Field label="Received on" htmlFor="adj-date">
                  <Input id="adj-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
              </div>
              <p className="text-xs text-ink-3">The recorded payments are replaced by one entry for this amount. Status and balance update automatically.</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setAdjusting(false)} disabled={pending}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Save received amount"}
                </Button>
              </div>
            </form>
          ) : (
            <>
              {balance > 0 && (
                <PaymentForm
                  key={`${inv.receivedPaise}-${data.payments.length}`}
                  invoiceId={inv.id}
                  balancePaise={balance}
                  taxablePaise={inv.taxablePaise}
                  onDone={() => void load()}
                />
              )}
              <Button variant="secondary" onClick={() => setAdjusting(true)}>
                Adjust / correct total received
              </Button>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
