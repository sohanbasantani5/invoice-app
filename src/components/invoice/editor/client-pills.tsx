"use client";

import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { clientTint } from "@/lib/profile/avatar-looks";
import { cn } from "@/lib/utils";
import type { ClientRow } from "@/types/database";

/** How many saved clients get a permanent pill; the rest are one click away under "All clients". */
export const PILL_COUNT = 6;

/** The pills shown: the active client first (so it is never missing), then the most recently used. */
export function pillClients<T extends { id: string }>(clients: T[], activeId: string | null): T[] {
  const active = activeId ? clients.find((c) => c.id === activeId) : undefined;
  return [...(active ? [active] : []), ...clients.filter((c) => c.id !== active?.id)].slice(0, PILL_COUNT);
}

const pill = (on: boolean) =>
  cn(
    "press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-[background-color,border-color,color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
    on ? "border-accent bg-accent text-on-accent shadow-[0_0_0_2px_var(--color-accent-soft)]" : "border-border bg-surface/70 text-ink-2 hover:border-border-strong hover:text-ink",
  );

/** Quick-select row above Bill to, in the style of the template bar. Every pill stays visible after one is chosen. */
export function ClientPills({
  clients,
  activeId,
  onPick,
  onNew,
}: {
  /** Most recently used first. */
  clients: ClientRow[];
  activeId: string | null;
  onPick: (c: ClientRow) => void;
  onNew: () => void;
}) {
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => pillClients(clients, activeId), [clients, activeId]);
  const sorted = useMemo(() => [...clients].sort((a, b) => a.name.localeCompare(b.name)), [clients]);
  const matches = sorted.filter((c) => `${c.name} ${c.city ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  if (clients.length === 0) return null;

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Clients" data-voice-clients-row>
      <span className="mr-1 text-[11px] font-semibold tracking-[0.14em] text-ink-3 uppercase">Clients</span>
      {shown.map((c) => {
        const on = c.id === activeId;
        const tint = clientTint(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            className={pill(on)}
            data-voice-client-pill={c.id}
            data-voice-client-name={c.name}
            data-voice-label={`Client ${c.name}`}
            onClick={() => onPick(c)}
          >
            <span aria-hidden className="size-2.5 shrink-0 rounded-full ring-1 ring-black/5" style={{ background: on ? "currentColor" : tint.dot }} />
            <span className="max-w-[10rem] truncate">{c.name}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={pill(false)}
        data-voice-label={`All clients${clients.length > PILL_COUNT ? `, ${clients.length} saved` : ""}`}
        data-voice-all-clients
        onClick={() => setAll(true)}
      >
        All clients{clients.length > PILL_COUNT ? ` (${clients.length})` : ""}
      </button>

      <Dialog open={all} onOpenChange={(o) => (setAll(o), o || setQuery(""))} title="All clients">
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 stroke-[1.5] text-ink-3" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search clients"
              aria-label="Search clients"
              className="h-10 w-full rounded-md border border-border bg-surface pr-3 pl-9 text-[0.9375rem] outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
            />
          </div>
          <ul className="max-h-[50dvh] overflow-y-auto" data-lenis-prevent data-voice-scroll>
            {matches.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  data-voice-client-pill={c.id}
                  data-voice-client-name={c.name}
                  data-voice-label={`Client ${c.name}`}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2", c.id === activeId && "bg-accent-soft")}
                  onClick={() => {
                    onPick(c);
                    setAll(false);
                  }}
                >
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: clientTint(c.id).dot }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  {c.city && <span className="shrink-0 text-xs text-ink-3">{c.city}</span>}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="px-2.5 py-3 text-sm text-ink-3">No client matches “{query}”.</li>}
          </ul>
          <button
            type="button"
            data-voice-label="New client"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong text-sm text-ink-2 hover:border-accent hover:text-accent"
            onClick={() => {
              setAll(false);
              onNew();
            }}
          >
            <Plus className="size-4 stroke-[1.5]" aria-hidden /> New client
          </button>
        </div>
      </Dialog>
    </div>
  );
}
