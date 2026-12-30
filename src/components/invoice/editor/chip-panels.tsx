"use client";

// One-click expandable pill toggles for the less-used parts of the editor.
// Every panel stays mounted (collapsed = zero height + inert), so its form fields stay registered
// and the live preview keeps reading them exactly as before.

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { SectionVariantContext } from "./section";

export type ChipPanel = { id: string; label: string; hint?: string; content: React.ReactNode };

export function ChipPanels({ panels, defaultOpen = [] }: { panels: ChipPanel[]; defaultOpen?: string[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(defaultOpen));
  const base = useId();
  const [openedAt, setOpenedAt] = useState<Record<string, number>>({});
  const toggle = (id: string) => {
    setOpenedAt((m) => ({ ...m, [id]: Date.now() }));
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  return (
    <div className="flex flex-col gap-3" data-name="editor-more-options">
      <div className="flex flex-wrap gap-2" role="group" aria-label="More options">
        {panels.map((p) => {
          const on = open.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              aria-expanded={on}
              aria-controls={`${base}-${p.id}`}
              data-voice-kind="section_panel"
              data-voice-panel={p.id}
              data-voice-label={p.label}
              data-opened-at={openedAt[p.id]}
              onClick={() => toggle(p.id)}
              className={cn(
                "press inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-[background-color,border-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                on ? "border-ink bg-ink text-bg" : "border-border bg-surface text-ink-2 hover:border-border-strong hover:text-ink",
              )}
            >
              {p.label}
              <ChevronDown
                aria-hidden
                className={cn("size-3.5 stroke-[1.75] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]", on && "rotate-180")}
              />
            </button>
          );
        })}
      </div>
      <SectionVariantContext.Provider value="bare">
        {panels.map((p) => {
          const on = open.has(p.id);
          return (
            <div
              key={p.id}
              id={`${base}-${p.id}`}
              inert={!on}
              className={cn(
                "relative grid transition-[grid-template-rows,opacity] duration-[350ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
                // relative + clipping: hidden absolutely-positioned inputs (sr-only file inputs) would otherwise
                // escape the collapsed panel and stretch the page.
                on ? "grid-rows-[1fr] opacity-100" : "pointer-events-none h-0 grid-rows-[0fr] overflow-hidden opacity-0",
              )}
            >
              <div className="overflow-hidden">
                <div className="rounded-2xl border border-border bg-surface px-4 py-4 md:px-5">
                  <p className="mb-3 text-[11px] font-semibold tracking-[0.14em] text-ink-3 uppercase">{p.label}</p>
                  {p.hint && <p className="-mt-2 mb-3 text-xs text-ink-3">{p.hint}</p>}
                  {p.content}
                </div>
              </div>
            </div>
          );
        })}
      </SectionVariantContext.Provider>
    </div>
  );
}
