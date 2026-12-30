"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/format";

/**
 * Single-series column chart in plain HTML. Columns ≤ 24px with a 4px rounded top,
 * square at the baseline; values live in a hover/focus tooltip and a screen-reader table.
 */
export function MonthlyChart({ months, emptyCaption }: { months: { label: string; paise: number }[]; emptyCaption?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...months.map((m) => m.paise), 1);
  const peak = months.reduce((best, m, i) => (m.paise > months[best].paise ? i : best), 0);

  return (
    <div className="mt-2 pt-8">
      <div className="relative h-48" aria-hidden>
        {[0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-black/[0.05] dark:border-white/[0.06]" style={{ bottom: `${f * 100}%` }} />
        ))}
        <div className="absolute inset-0 grid grid-cols-12 items-end gap-1.5 border-b border-black/[0.08] dark:border-white/[0.1]">
          {months.map((m, i) => (
            <div
              key={m.label}
              className="relative flex h-full items-end justify-center"
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onClick={() => setActive(i)}
            >
              <div
                className="bar-rise w-full max-w-7 rounded-full bg-gradient-to-t from-[#14533C] to-[#2E9B72] transition-[height,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ height: m.paise > 0 ? `max(${(m.paise / max) * 100}%, 8px)` : "4px", opacity: m.paise === 0 ? 0.18 : active === null || active === i ? 1 : 0.45, animationDelay: `${i * 35}ms` }}
              />
              {(active === i || (active === null && i === peak && m.paise > 0)) && (
                <div className={`pointer-events-none absolute bottom-full z-10 mb-2 rounded-lg border border-black/[0.06] bg-white px-2.5 py-1.5 text-xs whitespace-nowrap shadow-[0_8px_24px_rgba(15,23,42,0.12)] dark:border-white/10 dark:bg-surface ${i < 2 ? "left-0" : i > 9 ? "right-0" : "left-1/2 -translate-x-1/2"}`}>
                  <span className="text-ink-3">{m.label} </span>
                  <span className="tnum font-medium text-ink">{formatMoney(m.paise)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
        {emptyCaption && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-ink-3">{emptyCaption}</p>
        )}
      </div>
      <div className="mt-1.5 grid grid-cols-12 gap-0.5 text-center text-[11px] text-ink-3" aria-hidden>
        {months.map((m) => (
          <span key={m.label}>{m.label}</span>
        ))}
      </div>
      {/*
        Screen-reader copy of the chart. `sr-only` hides it visually (clip-path) but the table keeps its
        natural height (~300px), and as an absolutely positioned box with no positioned ancestor it
        stretched the whole page below the layout, so the sticky sidebar ended short of the bottom of
        the window. A zero-size, clipped, positioned box keeps it in the accessibility tree without
        adding scroll height. (Not on the chart wrapper: that would clip the hover tooltips.)
      */}
      <div className="relative size-0 overflow-hidden">
        <table className="sr-only">
          <caption>Amount billed per month</caption>
          <tbody>
            {months.map((m) => (
              <tr key={m.label}>
                <th scope="row">{m.label}</th>
                <td>{formatMoney(m.paise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
