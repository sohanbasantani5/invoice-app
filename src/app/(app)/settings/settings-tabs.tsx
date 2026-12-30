"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as m from "motion/react-m";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Pill tabs with a sliding active pill. The pill moves on click, before the server has rendered the panel. */
export function SettingsTabs({ tabs, active }: { tabs: readonly { id: string; label: string }[]; active: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(active);
  return (
    <nav aria-label="Settings sections" className="-mx-4 mb-8 overflow-x-auto px-4">
      <ul className="inline-flex gap-1 rounded-full border border-border bg-surface p-1">
        {tabs.map((t) => (
          <li key={t.id}>
            <Link
              href={`/settings?tab=${t.id}`}
              scroll={false}
              prefetch
              aria-current={active === t.id ? "page" : undefined}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                startTransition(() => {
                  setCurrent(t.id);
                  router.push(`/settings?tab=${t.id}`, { scroll: false });
                });
              }}
              className={cn(
                "relative block rounded-full px-4 py-1.5 text-sm whitespace-nowrap transition-colors duration-200",
                current === t.id ? "font-medium text-on-accent" : "text-ink-3 hover:text-ink",
              )}
            >
              {current === t.id && (
                <m.span layoutId="settings-active-pill" aria-hidden className="absolute inset-0 rounded-full bg-accent" transition={{ duration: 0.4, ease: EASE }} />
              )}
              <span className="relative">{t.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}