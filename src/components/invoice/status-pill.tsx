import type { InvoiceStatus } from "@/types/database";
import { effectiveStatus, STATUS_LABELS, type EffectiveStatus } from "@/lib/invoice/status";
import { cn } from "@/lib/utils";

/** Tinted background, a matching 1px border, a solid dot and semibold text, so the state reads at a glance in both themes. */
const CLS: Record<EffectiveStatus, string> = {
  paid: "border-[#6ee7b7] bg-[#d1fae5] text-[#065f46] [--dot:#059669] dark:border-emerald-500/40 dark:bg-emerald-950/70 dark:text-[#6ee7b7] dark:[--dot:#34d399]",
  overdue: "border-[#fca5a5] bg-[#fee2e2] text-[#991b1b] [--dot:#dc2626] dark:border-red-500/40 dark:bg-red-950/70 dark:text-[#fca5a5] dark:[--dot:#f87171]",
  sent: "border-[#fcd34d] bg-[#fef3c7] text-[#92400e] [--dot:#d97706] dark:border-amber-500/40 dark:bg-amber-950/70 dark:text-[#fcd34d] dark:[--dot:#fbbf24]",
  partially_paid: "border-[#93c5fd] bg-[#dbeafe] text-[#1e40af] [--dot:#2563eb] dark:border-blue-500/40 dark:bg-blue-950/70 dark:text-[#93c5fd] dark:[--dot:#60a5fa]",
  draft: "border-[#cbd5e1] bg-[#f1f5f9] text-[#475569] [--dot:#94a3b8] dark:border-slate-600/50 dark:bg-slate-800/70 dark:text-[#cbd5e1] dark:[--dot:#94a3b8]",
  cancelled: "border-[#e2e8f0] bg-[#f8fafc] text-[#64748b] line-through [--dot:#94a3b8] dark:border-slate-700/50 dark:bg-slate-800/40 dark:text-slate-400 dark:opacity-70 dark:[--dot:#64748b]",
};
export { effectiveStatus } from "@/lib/invoice/status";

/** High-contrast status pill. Overdue is computed from the due date, never stored. */
export function StatusPill({ status, dueDate, className }: { status: InvoiceStatus; dueDate: string | null; className?: string }) {
  const s = effectiveStatus(status, dueDate);
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold", CLS[s], className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-[var(--dot)]" />
      {STATUS_LABELS[s]}
    </span>
  );
}
