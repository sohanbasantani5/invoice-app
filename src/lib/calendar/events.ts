/** Invoice calendar: pure helpers that turn invoices into dated events and month grids. */

export type CalendarKind = "issue" | "due" | "overdue" | "paid";

export type CalendarInvoice = {
  id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string | null;
  status: string;
  total_paise: number;
  currency: string;
  paid_at: string | null;
  client: string;
};

export type CalendarEvent = {
  date: string; // YYYY-MM-DD
  kind: CalendarKind;
  invoiceId: string;
  number: string;
  client: string;
  totalPaise: number;
  currency: string;
  status: string;
};

export const KIND_LABEL: Record<CalendarKind, string> = {
  issue: "Issued",
  due: "Due",
  overdue: "Overdue",
  paid: "Paid",
};

const OPEN = new Set(["sent", "partially_paid"]);
const IST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");

/** The IST calendar day of a timestamp ("2026-01-10T20:00:00Z" is 11 Jan in India). */
export function istDay(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? day(ts) : IST.format(d);
}

/**
 * One event per milestone: issued (not cancelled), due (open invoices), overdue (open and past due,
 * shown on its due date) and paid (on the day it was settled). Drafts only show their issue date.
 */
export function buildCalendarEvents(invoices: CalendarInvoice[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const inv of invoices) {
    if (inv.status === "cancelled") continue;
    const base = {
      invoiceId: inv.id,
      number: inv.invoice_number,
      client: inv.client,
      totalPaise: inv.total_paise,
      currency: inv.currency,
      status: inv.status,
    };
    const issue = day(inv.issue_date);
    if (issue) out.push({ ...base, date: issue, kind: "issue" });
    const due = day(inv.due_date);
    if (due && OPEN.has(inv.status)) out.push({ ...base, date: due, kind: due < today ? "overdue" : "due" });
    if (inv.status === "paid") {
      const paid = istDay(inv.paid_at) || issue;
      if (paid) out.push({ ...base, date: paid, kind: "paid" });
    }
  }
  const order: Record<CalendarKind, number> = { overdue: 0, due: 1, paid: 2, issue: 3 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || a.number.localeCompare(b.number));
}

export function eventsByDate(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return map;
}

/** Open invoices due today or later, soonest first. */
export function comingUp(events: CalendarEvent[], today: string, limit = 5): CalendarEvent[] {
  return events.filter((e) => e.kind === "due" && e.date >= today).slice(0, limit);
}

/** Weeks (Sunday first) covering a month. Each cell is an ISO date plus whether it belongs to that month. */
export function monthGrid(year: number, month: number): { date: string; inMonth: boolean }[][] {
  const first = new Date(Date.UTC(year, month, 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  const weeks: { date: string; inMonth: boolean }[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < 6; w++) {
    const week: { date: string; inMonth: boolean }[] = [];
    for (let d = 0; d < 7; d++) {
      week.push({ date: cursor.toISOString().slice(0, 10), inMonth: cursor.getUTCMonth() === month });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (w >= 4 && !week.some((c) => c.inMonth)) break; // no empty trailing row
    weeks.push(week);
  }
  return weeks;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const t = year * 12 + month + delta;
  return { year: Math.floor(t / 12), month: ((t % 12) + 12) % 12 };
}
/** ISO date for a day number in a month (0-based month); null when that month has no such day. */
export function dayInMonth(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month, day));
  return day >= 1 && d.getUTCMonth() === month ? d.toISOString().slice(0, 10) : null;
}