"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as m from "motion/react-m";
import { cn } from "@/lib/utils";
import { E_OUT } from "./primitives";

export type PillTab = { id: string; label: string; href: string };

/** Link pills with a sliding active pill. It moves on click, before the server has rendered the result. */
export function PillTabs({ tabs, active, layoutId, label, className }: { tabs: PillTab[]; active: string; layoutId: string; label: string; className?: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(active);
  return (
    <nav aria-label={label} className={cn("-mx-4 overflow-x-auto px-4", className)}>
      <ul className="inline-flex gap-1 rounded-full border border-border bg-surface p-1">
        {tabs.map((t) => (
          <li key={t.id}>
            <Link
              href={t.href}
              scroll={false}
              prefetch
              aria-current={active === t.id ? "page" : undefined}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                startTransition(() => {
                  setCurrent(t.id);
                  router.push(t.href, { scroll: false });
                });
              }}
              className={cn(
                "relative block rounded-full px-4 py-1.5 text-sm whitespace-nowrap transition-colors duration-200",
                current === t.id ? "font-medium text-on-accent" : "text-ink-3 hover:text-ink",
              )}
            >
              {current === t.id && <m.span layoutId={layoutId} aria-hidden className="absolute inset-0 rounded-full bg-accent" transition={{ duration: 0.35, ease: E_OUT }} />}
              <span className="relative">{t.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
