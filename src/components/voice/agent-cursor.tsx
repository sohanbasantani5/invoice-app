"use client";

import { useSyncExternalStore } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cursor } from "@/lib/voice/cursor-store";

const GLIDE = { duration: 0.52, ease: [0.22, 1, 0.36, 1] } as const;
const GLIDE_FAST = { duration: 0.24, ease: [0.22, 1, 0.36, 1] } as const;
const MAX_SHOWN = 8;

/** Shows where the voice or text agent is acting. Never takes pointer events. */
export function AgentCursor() {
  const s = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.server);
  const reduce = useReducedMotion();
  const glide = s.fast ? GLIDE_FAST : GLIDE;
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  // Keep the status card on screen near the right and bottom edges.
  const flipX = s.x > vw - 260;
  const flipY = s.y > vh - (s.options.length ? 280 : 90);

  return (
    <div className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden" data-agent-cursor aria-hidden>
      <AnimatePresence>
        {s.visible && s.ring && (
          <m.div
            key={`ring-${s.tap}-${s.ring.x}-${s.ring.y}`}
            className="absolute rounded-xl ring-2 ring-emerald-500/70"
            style={{ left: s.ring.x - 3, top: s.ring.y - 3, width: s.ring.width + 6, height: s.ring.height + 6 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 1, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.75 }}
          />
        )}
        {s.visible && (
          <m.div
            key="pointer"
            className="absolute top-0 left-0"
            initial={{ x: vw / 2, y: 20, opacity: 0, scale: 0.8 }}
            animate={{ x: s.x, y: s.y, opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={reduce ? { duration: 0 } : { x: glide, y: glide, default: { duration: s.fast ? 0.16 : 0.3 } }}
          >
            {!reduce && s.tap > 0 && (
              <m.span
                key={s.tap}
                className="absolute -top-4 -left-4 size-8 rounded-full border-2 border-emerald-400"
                initial={{ scale: 0.3, opacity: 0.9 }}
                animate={{ scale: 1.6, opacity: 0 }}
                transition={{ duration: 0.45, ease: "easeOut" }}
              />
            )}
            <m.svg
              key={`arrow-${s.tap}`}
              width="22"
              height="22"
              viewBox="0 0 22 22"
              className="relative drop-shadow-md"
              initial={reduce || s.tap === 0 ? false : { scale: 0.75 }}
              animate={{ scale: 1 }}
            >
              <path d="M2 2l6.5 17 2.6-7.4L18.5 9z" fill="#1d7347" stroke="#f1f8f3" strokeWidth="1.6" strokeLinejoin="round" />
            </m.svg>
            <div
              className={`absolute w-max max-w-[240px] rounded-xl border border-emerald-400/25 bg-[#0d2e1e]/95 px-2.5 py-1.5 text-[#f1f8f3] shadow-xl ${flipX ? "right-0" : "left-4"} ${flipY ? "bottom-3" : "top-5"}`}
            >
              <p className="text-[9px] font-medium tracking-[0.14em] text-emerald-200/60 uppercase">{s.label || "Voice"}</p>
              <p className="flex items-center gap-1.5 text-xs">
                {s.waiting && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />}
                {s.message}
              </p>
              {s.options.length > 0 && (
                <ul className="mt-1 space-y-0.5 border-t border-emerald-400/15 pt-1 text-[11px] text-emerald-50/80">
                  {s.options.slice(0, MAX_SHOWN).map((o, i) => (
                    <li key={o} className="truncate">{i + 1}. {o}</li>
                  ))}
                  {s.options.length > MAX_SHOWN && <li>+{s.options.length - MAX_SHOWN} more</li>}
                </ul>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
