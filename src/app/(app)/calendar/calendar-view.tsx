"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { E_OUT, Rise, Row, Stagger } from "@/components/motion/primitives";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, formatMoney } from "@/lib/format";
import { useVoiceActions } from "@/lib/voice/use-voice-actions";
import {
  KIND_LABEL,
  buildCalendarEvents,
  comingUp,
  dayInMonth,
  eventsByDate,
  monthGrid,
  shiftMonth,
  type CalendarEvent,
  type CalendarInvoice,
  type CalendarKind,
} from "@/lib/calendar/events";

/** The month slides in from the side you are moving towards. */
const monthV = {
  hidden: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  show: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40 }),
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const PILL: Record<CalendarKind, string> = {
  issue: "bg-[#E3F3EA] text-[#14533C] dark:bg-[#173a2c] dark:text-[#7fd0ad]",
  due: "border border-[#fcd34d] bg-[#fef3c7] font-semibold text-[#92400e] dark:border-amber-500/40 dark:bg-amber-950/70 dark:text-[#fcd34d]",
  overdue: "border border-[#fca5a5] bg-[#fee2e2] font-semibold text-[#991b1b] dark:border-red-500/40 dark:bg-red-950/70 dark:text-[#fca5a5]",
  paid: "border border-[#6ee7b7] bg-[#d1fae5] font-semibold text-[#065f46] dark:border-emerald-500/40 dark:bg-emerald-950/70 dark:text-[#6ee7b7]",
};
const DOT: Record<CalendarKind, string> = {
  issue: "bg-[#2E9B72]",
  due: "bg-[#d97706]",
  overdue: "bg-[#dc2626]",
  paid: "bg-[#059669]",
};

const href = (e: CalendarEvent) => (e.status === "draft" ? `/invoices/${e.invoiceId}/edit` : `/invoices/${e.invoiceId}`);

function EventRow({ e }: { e: CalendarEvent }) {
  return (
    <Link href={href(e)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-300 hover:bg-accent/[0.06]">
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", PILL[e.kind])}>{KIND_LABEL[e.kind]}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{e.client}</p>
        <p className="tnum truncate text-xs text-ink-3">{e.number}</p>
      </div>
      <span className="tnum text-sm font-semibold">{formatMoney(e.totalPaise, e.currency)}</span>
    </Link>
  );
}

export function CalendarView({ invoices, today, initialDay }: { invoices: CalendarInvoice[]; today: string; initialDay?: number }) {
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [dir, setDir] = useState(1);
  const [selected, setSelected] = useState(
    () => (initialDay ? dayInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, initialDay) : null) ?? today,
  );

  // "Select 24" picks that day in the month on screen.
  useVoiceActions((action) => {
    if (action.type !== "select_calendar_date") return;
    const date = dayInMonth(year, month, action.day);
    if (!date) return `${MONTH_NAMES[month]} has no day ${action.day}`;
    setSelected(date);
    return `Selected ${formatDate(date)}`;
  });

  const events = useMemo(() => buildCalendarEvents(invoices, today), [invoices, today]);
  const byDate = useMemo(() => eventsByDate(events), [events]);
  const upcoming = useMemo(() => comingUp(events, today), [events, today]);
  const weeks = monthGrid(year, month);
  const dayEvents = byDate.get(selected) ?? [];

  const go = (delta: number) => {
    const n = shiftMonth(year, month, delta);
    setDir(delta);
    setYear(n.year);
    setMonth(n.month);
  };
  const goToday = () => {
    setDir(Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 < year * 12 + month ? -1 : 1);
    setYear(Number(today.slice(0, 4)));
    setMonth(Number(today.slice(5, 7)) - 1);
    setSelected(today);
  };

  return (
    <Stagger className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <Rise as="section" aria-label="Month" className="relative overflow-hidden rounded-[20px] border border-white/90 bg-white p-4 shadow-[0_4px_24px_rgba(15,23,42,0.04)] md:p-5 dark:border-white/[0.06] dark:bg-surface">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-heading text-[1.25rem] font-semibold tracking-tight">
            {MONTH_NAMES[month]} {year}
          </h2>
          <button type="button" onClick={goToday} className="h-9 rounded-full border border-border px-4 text-sm font-medium hover:bg-surface-2">
            Today
          </button>
          <div className="flex gap-1">
            <button type="button" onClick={() => go(-1)} aria-label="Previous month" className="grid size-9 place-items-center rounded-full border border-border hover:bg-surface-2">
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next month" className="grid size-9 place-items-center rounded-full border border-border hover:bg-surface-2">
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-3 text-xs text-ink-2" aria-label="Legend">
          {(Object.keys(KIND_LABEL) as CalendarKind[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", DOT[k])} aria-hidden />
              {KIND_LABEL[k]}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 border-b border-border pb-2 text-center text-[11px] font-medium tracking-wide text-ink-3 uppercase">
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <m.div
          key={`${year}-${month}`}
          custom={dir}
          variants={monthV}
          initial="hidden"
          animate="show"
          exit="exit"
          transition={{ duration: 0.3, ease: E_OUT }}
          className="grid grid-cols-7 gap-px pt-1"
        >
          {weeks.flat().map((cell) => {
            const list = byDate.get(cell.date) ?? [];
            const isToday = cell.date === today;
            const isSel = cell.date === selected;
            return (
              <button
                key={cell.date}
                type="button"
                data-date={cell.date}
                onClick={() => setSelected(cell.date)}
                aria-label={`${formatDate(cell.date)}${list.length ? `, ${list.length} event${list.length === 1 ? "" : "s"}` : ""}`}
                aria-pressed={isSel}
                className={cn(
                  "relative flex min-h-[4.5rem] flex-col items-stretch gap-1 rounded-xl p-1.5 text-left transition-colors duration-200 md:min-h-[5.75rem]",
                  cell.inMonth ? "" : "opacity-40",
                  isSel ? "" : "hover:bg-black/[0.03] dark:hover:bg-white/[0.04]",
                )}
              >
                {isSel && (
                  <m.span
                    layoutId={`cal-selected-${year}-${month}`}
                    aria-hidden
                    className="absolute inset-0 rounded-xl bg-accent/[0.08] ring-1 ring-accent/40"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
                <span
                  className={cn(
                    "tnum grid size-6 place-items-center rounded-full text-xs",
                    isToday ? "bg-accent font-semibold text-on-accent" : "text-ink-2",
                  )}
                >
                  {Number(cell.date.slice(8))}
                </span>
                <span className="hidden flex-col gap-0.5 md:flex">
                  {list.slice(0, 2).map((e) => (
                    <span key={e.kind + e.invoiceId} className={cn("truncate rounded-md px-1.5 py-0.5 text-[10px] leading-tight font-medium", PILL[e.kind])}>
                      {KIND_LABEL[e.kind]} · {e.client}
                    </span>
                  ))}
                  {list.length > 2 && <span className="px-1 text-[10px] text-ink-3">+{list.length - 2} more</span>}
                </span>
                <span className="flex gap-0.5 md:hidden">
                  {[...new Set(list.map((e) => e.kind))].map((k) => (
                    <span key={k} className={cn("size-1.5 rounded-full", DOT[k])} aria-hidden />
                  ))}
                </span>
              </button>
            );
          })}
        </m.div>
        </AnimatePresence>
      </Rise>

      <div className="flex flex-col gap-4">
        <Rise as="section" aria-label="Selected day" className="rounded-[20px] border border-white/90 bg-white p-2 shadow-[0_4px_24px_rgba(15,23,42,0.04)] dark:border-white/[0.06] dark:bg-surface">
          <h2 className="px-3 pt-3 pb-1 font-heading text-[1.0625rem] font-semibold tracking-tight">Selected day</h2>
          <p className="px-3 pb-2 text-caption">{formatDate(selected)}</p>
          {dayEvents.length === 0 ? (
            <p className="px-3 pt-2 pb-5 text-sm text-ink-3">Nothing on this day.</p>
          ) : (
            <Stagger as="ul" key={selected}>
              {dayEvents.map((e) => (
                <Row key={e.kind + e.invoiceId}>
                  <EventRow e={e} />
                </Row>
              ))}
            </Stagger>
          )}
        </Rise>

        <Rise as="section" aria-label="Coming up" className="rounded-[20px] border border-white/90 bg-white p-2 shadow-[0_4px_24px_rgba(15,23,42,0.04)] dark:border-white/[0.06] dark:bg-surface">
          <h2 className="flex items-center gap-2 px-3 pt-3 pb-1 font-heading text-[1.0625rem] font-semibold tracking-tight">
            <CalendarDays className="size-4 text-accent" aria-hidden /> Coming up
          </h2>
          {upcoming.length === 0 ? (
            <p className="px-3 pt-2 pb-5 text-sm text-ink-3">No upcoming due dates.</p>
          ) : (
            <ul>
              {upcoming.map((e) => (
                <li key={e.invoiceId}>
                  <Link href={href(e)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-300 hover:bg-accent/[0.06]">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.client}</p>
                      <p className="tnum truncate text-xs text-ink-3">
                        {e.number} · due {formatDate(e.date)}
                      </p>
                    </div>
                    <span className="tnum text-sm font-semibold">{formatMoney(e.totalPaise, e.currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Rise>
      </div>
    </Stagger>
  );
}