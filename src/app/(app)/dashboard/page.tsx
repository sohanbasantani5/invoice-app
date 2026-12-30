import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Bell, CheckCircle2, Clock, FileText, Plus, UserPlus } from "lucide-react";
import { getProfile, getUser } from "@/lib/auth/server";
import { PageHeader } from "@/components/shell/page-header";
import { DashboardSkeleton } from "@/components/shell/skeletons";
import { StatusPill } from "@/components/invoice/status-pill";
import { MonthlyChart } from "./monthly-chart";
import { CountUpMoney } from "@/components/motion/count-up";
import { financialYear, financialYearRange } from "@/lib/invoice/numbering";
import { isOverdue } from "@/lib/invoice/overdue";
import { addDaysISO, formatDate, formatMoney, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

const TONES = {
  emerald: "bg-[#E3F3EA] text-[#14533C] dark:bg-[#173a2c] dark:text-[#7fd0ad]",
  amber: "bg-[#FFF1DC] text-[#9A5B0B] dark:bg-[#3a2a12] dark:text-[#e5b062]",
  rose: "bg-[#FDE7E7] text-[#B23A3A] dark:bg-[#3a1b1b] dark:text-[#ec8c8c]",
} as const;

/** Frosted-glass metric card with an Apple-style tinted icon squircle. */
function MetricCard({
  label,
  paise,
  hint,
  icon: Icon,
  tone,
  i,
  progress,
  danger,
}: {
  label: string;
  paise: number;
  hint?: string;
  icon: typeof CheckCircle2;
  tone: keyof typeof TONES;
  i: number;
  progress?: number;
  danger?: boolean;
}) {
  return (
    <div
      className="rise-in lift flex flex-col rounded-2xl border border-white/90 bg-white/80 p-5 shadow-[0_4px_24px_rgba(15,23,42,0.04)] backdrop-blur-xl dark:border-white/[0.06] dark:bg-surface/80"
      style={{ ["--i" as string]: i }}
    >
      <div className="flex items-center gap-3">
        <span className={cn("grid size-9 place-items-center rounded-[11px]", TONES[tone])}>
          <Icon className="size-[18px] stroke-[1.9]" aria-hidden />
        </span>
        <p className="text-sm font-medium text-ink-2">{label}</p>
      </div>
      <p className={cn("tnum mt-4 font-heading text-[1.625rem] leading-none font-semibold tracking-[-0.02em]", danger && "text-danger")}><CountUpMoney paise={paise} /></p>
      {progress !== undefined && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]" role="img" aria-label={`${Math.round(progress)}% collected`}>
          <div className="h-full rounded-full bg-gradient-to-r from-[#1D7A57] to-[#14533C]" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
        </div>
      )}
      {hint && <p className="mt-2 text-caption">{hint}</p>}
    </div>
  );
}

function monogram(name: string) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return w.length === 0 ? "?" : w.length === 1 ? w[0].slice(0, 2).toUpperCase() : (w[0][0] + w[1][0]).toUpperCase();
}
/** The numbers, chart and recent invoices. Streams in after the header so the page paints without waiting for these queries. */
async function DashboardData({ supabase, today }: { supabase: Awaited<ReturnType<typeof getUser>>["supabase"]; today: string }) {
  const fy = financialYear(today);
  const { start, end } = financialYearRange(today);

  const [{ data: fyInvoices }, { data: open }, { data: payments }, { data: recent }] = await Promise.all([
    supabase
      .from("invoices")
      .select("issue_date, total_paise, status, currency")
      .gte("issue_date", start)
      .lte("issue_date", end)
      .not("status", "in", "(draft,cancelled)"),
    supabase.from("invoices").select("id, invoice_number, buyer, total_paise, tds_paise, amount_paid_paise, due_date, status").in("status", ["sent", "partially_paid"]),
    supabase.from("payments").select("amount_paise").gte("paid_on", start).lte("paid_on", end),
    supabase
      .from("invoices")
      .select("id, invoice_number, issue_date, due_date, status, total_paise, currency, buyer")
      .order("issue_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const inr = (fyInvoices ?? []).filter((i) => i.currency === "INR");
  const invoiced = inr.reduce((a, i) => a + i.total_paise, 0);
  const received = (payments ?? []).reduce((a, p) => a + p.amount_paise, 0);
  const balance = (i: { total_paise: number; tds_paise: number; amount_paid_paise: number }) => Math.max(0, i.total_paise - i.tds_paise - i.amount_paid_paise);
  const outstanding = (open ?? []).reduce((a, i) => a + balance(i), 0);
  const overdue = (open ?? []).filter((i) => isOverdue(i.status, i.due_date, today));
  const overdueAmount = overdue.reduce((a, i) => a + balance(i), 0);

  const weekEnd = addDaysISO(today, 7);
  const dueSoon = (open ?? [])
    .filter((i) => i.due_date && i.due_date >= today && i.due_date <= weekEnd)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
  const dueSoonAmount = dueSoon.reduce((a, i) => a + balance(i), 0);
  const nextDue = dueSoon[0];

  const months = MONTHS.map((label) => ({ label, paise: 0 }));
  for (const i of inr) {
    const m = Number(i.issue_date.slice(5, 7));
    months[(m + 8) % 12].paise += i.total_paise;
  }

  const hasAny = (recent ?? []).length > 0;
  const hasBilling = months.some((m) => m.paise > 0);

  return (
        <div className="flex flex-col gap-4">
          <section aria-label="This financial year" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {/* Flagship revenue card */}
            <div
              className="rise-in relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#0D231C] via-[#133A2E] to-[#194E3E] p-6 text-white shadow-[0_12px_40px_rgba(13,35,28,0.28)] md:col-span-2 md:row-span-2"
              style={{ ["--i" as string]: 0 }}
            >
              <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[22px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.10)]" />
              <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-[#DDFB4B]/10 blur-3xl" />
              <div className="relative flex h-full flex-col">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-white/70">Invoiced this FY</p>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-white/85 ring-1 ring-white/15">
                    {inr.length} invoice{inr.length === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="tnum mt-4 font-heading text-[2.75rem] leading-none font-semibold tracking-[-0.035em] sm:text-[3.25rem]"><CountUpMoney paise={invoiced} /></p>
                <p className="mt-3 text-sm text-white/60">Financial year {fy}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-8">
                  <Link href="/invoices/new" className="press inline-flex h-11 items-center gap-2 rounded-full bg-[#DDFB4B] px-5 text-sm font-semibold text-[#0D231C] hover:bg-[#e6fc72]">
                    <Plus className="size-4 stroke-[2.25]" aria-hidden /> New Invoice
                  </Link>
                  <Link href="/clients?new=1" className="press inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-medium text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/15">
                    <UserPlus className="size-4" aria-hidden /> Add Client
                  </Link>
                </div>
              </div>
            </div>
            <MetricCard
              label="Received"
              paise={received}
              icon={CheckCircle2}
              tone="emerald"
              i={1}
              progress={invoiced > 0 ? (received / invoiced) * 100 : 0}
              hint={invoiced > 0 ? `${Math.round((received / invoiced) * 100)}% of invoiced collected` : undefined}
            />
            <MetricCard label="Outstanding" paise={outstanding} icon={Clock} tone="amber" i={2} hint={`${(open ?? []).length} open`} />
            <MetricCard
              label="Overdue"
              paise={overdueAmount}
              icon={AlertTriangle}
              tone="rose"
              i={3}
              danger={overdue.length > 0}
              hint={overdue.length ? `${overdue.length} invoice${overdue.length === 1 ? "" : "s"} past due` : "Nothing overdue"}
            />
            <div
              className="rise-in lift flex flex-col rounded-2xl border border-white/90 bg-white/80 p-5 shadow-[0_4px_24px_rgba(15,23,42,0.04)] backdrop-blur-xl dark:border-white/[0.06] dark:bg-surface/80"
              style={{ ["--i" as string]: 4 }}
            >
              <div className="flex items-center gap-3">
                <span className={cn("grid size-9 place-items-center rounded-[11px]", TONES.amber)}>
                  <Bell className="size-[18px] stroke-[1.9]" aria-hidden />
                </span>
                <p className="text-sm font-medium text-ink-2">Due soon</p>
              </div>
              {nextDue ? (
                <>
                  <p className="tnum mt-4 font-heading text-[1.625rem] leading-none font-semibold tracking-[-0.02em]">
                    <CountUpMoney paise={dueSoonAmount} />
                  </p>
                  <p className="mt-2 truncate text-caption">
                    {((nextDue.buyer as { name?: string } | null)?.name ?? "") || "—"} · {nextDue.invoice_number} · due {formatDate(nextDue.due_date)}
                  </p>
                  <Link href={`/invoices/${nextDue.id}`} className="mt-1 text-sm font-medium text-accent hover:underline">
                    View
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-4 font-heading text-[1.625rem] leading-none font-semibold tracking-[-0.02em]">All caught up</p>
                  <p className="mt-2 text-caption">Nothing due this week</p>
                </>
              )}
            </div>          </section>

          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <section
              className="rise-in rounded-[22px] border border-white/90 bg-white/80 p-5 shadow-[0_4px_24px_rgba(15,23,42,0.04)] backdrop-blur-xl dark:border-white/[0.06] dark:bg-surface/80"
              style={{ ["--i" as string]: 4 }}
            >
              <h2 className="font-heading text-[1.0625rem] font-semibold tracking-tight">Billed per month</h2>
              <p className="text-caption">April {fy.slice(0, 4)} – March 20{fy.slice(5, 7)}</p>
              <MonthlyChart months={months} emptyCaption={hasBilling ? undefined : "Your monthly billing graph will fill in as you create invoices"} />
            </section>

            <section
              className="rise-in rounded-[22px] border border-white/90 bg-white/80 shadow-[0_4px_24px_rgba(15,23,42,0.04)] backdrop-blur-xl dark:border-white/[0.06] dark:bg-surface/80"
              style={{ ["--i" as string]: 5 }}
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-2">
                <h2 className="font-heading text-[1.0625rem] font-semibold tracking-tight">Recent invoices</h2>
                <Link href="/invoices" className="text-sm font-medium text-accent hover:underline">
                  View all
                </Link>
              </div>
              {!hasAny ? (
                <div className="flex flex-col items-center gap-4 px-6 pt-8 pb-10 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent">
                    <FileText className="size-5 stroke-[1.5]" aria-hidden />
                  </span>
                  <p className="max-w-[16rem] text-sm text-ink-2">No invoices yet. Your latest ones will show up here.</p>
                  <Link href="/invoices/new" className="press inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-bg hover:bg-ink/90">
                    <Plus className="size-4 stroke-[2.25]" aria-hidden /> Create your first invoice
                  </Link>
                </div>
              ) : (
              <ul className="px-2 pb-2">
                {(recent ?? []).map((r, n) => {
                  const client = (r.buyer as { name?: string } | null)?.name || "—";
                  return (
                    <li key={r.id} data-voice-row={r.invoice_number} className="rise-in" style={{ ["--i" as string]: 6 + n }}>
                      <Link
                        href={`/invoices/${r.id}`}
                        data-voice-row-action="open"
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-accent/[0.05]"
                      >
                        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#E8F1FF] to-[#EBF7F1] text-xs font-semibold text-[#14533C] ring-1 ring-black/[0.04] dark:from-[#1d2a3a] dark:to-[#1a2e26] dark:text-[#7fd0ad]">
                          {monogram(client)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{client}</p>
                          <p className="tnum truncate text-xs text-ink-3">
                            {r.invoice_number} · {formatDate(r.issue_date)}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="tnum text-sm font-semibold">{formatMoney(r.total_paise, r.currency)}</span>
                          <StatusPill status={r.status} dueDate={r.due_date} />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              )}
            </section>
          </div>
        </div>
  );
}

export default async function DashboardPage() {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  const today = todayISO();
  const { profile } = await getProfile(); // already fetched by the layout
  const name = profile?.business_name || profile?.legal_name || "";

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-6">
      <PageHeader
        title={name ? `Hello, ${name.split(" ")[0]}` : "Dashboard"}
        description={`Financial year ${financialYear(today)}`}
      />
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardData supabase={supabase} today={today} />
      </Suspense>
    </div>
  );
}
