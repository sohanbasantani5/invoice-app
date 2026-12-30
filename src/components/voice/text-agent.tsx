"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { ArrowUp, Loader2, Square, X } from "lucide-react";
import { TEMPLATES } from "@/components/invoice/templates/registry";
import { cn } from "@/lib/utils";
import { cursor } from "@/lib/voice/cursor-store";
import { STOP_VOICE_EVENT } from "@/lib/voice/section-events";
import { executeTextPlan } from "@/lib/voice/text-executor";
import type { TextPlan } from "@/lib/voice/text-plan";
import { GENERIC_STARTERS, type TextSuggestion } from "@/lib/voice/text-suggestions";
import { readVoiceContext } from "@/lib/voice/voice-bus";

const E_OUT = [0.22, 1, 0.36, 1] as const;

type Progress = { current: number; total: number; label: string };

/** Right-side floating `T` pill and one-shot text-to-action command card. */
export function TextAgent() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const reduce = useReducedMotion();

  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chips, setChips] = useState<readonly TextSuggestion[]>(GENERIC_STARTERS);
  const loadedChipsRef = useRef(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open || loadedChipsRef.current) return;
    loadedChipsRef.current = true;
    fetch("/api/voice/text-suggestions")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { suggestions?: TextSuggestion[] } | null) => {
        if (data?.suggestions?.length) setChips(data.suggestions.slice(0, 3));
      })
      .catch(() => {
        // Keep generic starter chips silently on network failure.
      });
  }, [open]);

  const stopVoice = () => {
    document.dispatchEvent(new Event(STOP_VOICE_EVENT));
  };

  const stopRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    cursor.hide();
    setPlanning(false);
    setBusy(false);
    setProgress(null);
    setStatus("Stopped");
  }, []);

  const openCard = () => {
    stopVoice();
    setOpen(true);
    setError(null);
    setStatus(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const closeCard = useCallback(() => {
    if (busy) stopRun();
    setOpen(false);
  }, [busy, stopRun]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeCard();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeCard]);

  const run = async () => {
    const text = prompt.trim();
    if (!text || busy) return;

    stopVoice();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setPlanning(true);
    setError(null);
    setStatus(null);
    setProgress(null);

    try {
      const ctx = readVoiceContext();
      const res = await fetch("/api/voice/text-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text,
          currentPath: pathname,
          savedClients: ctx.savedClients,
          savedTemplates: TEMPLATES.map((t) => t.name),
        }),
        signal: ac.signal,
      });

      const data = (await res.json().catch(() => ({}))) as { plan?: TextPlan; error?: string; provider?: string; retryAfter?: number };
      if (!res.ok || !data.plan) {
        if (res.status === 429) {
          throw new Error(data.retryAfter ? `Rate limited — try again in ${data.retryAfter}s` : "Rate limited — try again shortly");
        }
        throw new Error(data.error || "Could not plan that instruction");
      }

      setPlanning(false);
      const message = await executeTextPlan(data.plan, {
        currentPath: pathname,
        push: (p) => router.push(p),
        signal: ac.signal,
        onStep: (current, total, label) => setProgress({ current, total, label }),
      });

      setStatus(message);
      if (message.startsWith("Done")) setPrompt("");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setStatus("Stopped");
      } else {
        setError(err instanceof Error ? err.message : "Failed to run command");
      }
      cursor.hide();
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setPlanning(false);
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div data-voice-assistant className="pointer-events-none fixed top-1/2 right-5 z-50 -translate-y-1/2">
      <AnimatePresence mode="wait" initial={false}>
        {!open ? (
          <m.button
            key="pill"
            type="button"
            onClick={openCard}
            aria-label="Text agent"
            title="Text agent (describe an invoice to build)"
            initial={reduce ? false : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.2, ease: E_OUT }}
            className="pointer-events-auto grid size-9 place-items-center rounded-full border border-emerald-400/25 bg-[#0d2e1e]/95 text-sm font-semibold tracking-tight text-[#f1f8f3] shadow-lg backdrop-blur transition-transform duration-150 hover:scale-105 hover:bg-[#123d28] active:scale-95"
          >
            T
          </m.button>
        ) : (
          <m.div
            key="card"
            role="dialog"
            aria-label="Text agent"
            initial={reduce ? false : { opacity: 0, x: 12, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 12, scale: 0.96 }}
            transition={{ duration: 0.24, ease: E_OUT }}
            className="pointer-events-auto w-[min(21rem,calc(100vw-2.5rem))] rounded-2xl border border-emerald-400/25 bg-[#0d2e1e]/95 p-3 text-[#f1f8f3] shadow-2xl backdrop-blur"
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid size-5 place-items-center rounded-md bg-emerald-400/15 text-[11px] font-bold text-emerald-300">T</span>
                <span className="text-xs font-medium tracking-wide text-emerald-50/90">Text Agent</span>
              </div>
              <button
                type="button"
                onClick={closeCard}
                aria-label="Close text agent"
                title="Close (Esc)"
                className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-emerald-100/60 hover:bg-white/10 hover:text-white"
              >
                <span>Esc</span>
                <X className="size-3" aria-hidden />
              </button>
            </div>

            <textarea
              ref={inputRef}
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void run();
                }
              }}
              disabled={busy}
              placeholder="Describe what to build… e.g. Create a new invoice for your client, 2 projects, total ₹1 lakh, 15 days due"
              className="w-full resize-none rounded-xl border border-emerald-400/20 bg-black/20 px-3 py-2 text-xs leading-relaxed text-emerald-50 caret-emerald-300 selection:bg-emerald-500/40 selection:text-white placeholder:text-emerald-100/40 focus:border-emerald-400/50 focus:outline-none disabled:opacity-60"
            />

            {!busy && (
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Starter prompts">
                {chips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setPrompt(chip.prompt);
                      setError(null);
                      setStatus(null);
                      requestAnimationFrame(() => inputRef.current?.focus());
                    }}
                    title={chip.prompt}
                    className="max-w-full truncate rounded-full border border-emerald-400/20 bg-white/5 px-2 py-0.5 text-[10px] leading-snug text-emerald-100/75 transition hover:border-emerald-400/40 hover:bg-emerald-400/10 hover:text-emerald-50"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}

            {(planning || progress) && (
              <div className="mt-2 flex items-center gap-2 text-[11px] text-emerald-200/90" aria-live="polite">
                <Loader2 className="size-3 shrink-0 animate-spin text-emerald-400" aria-hidden />
                <span className="truncate">
                  {planning
                    ? "Planning steps…"
                    : progress
                      ? `Step ${progress.current}/${progress.total} · ${progress.label}`
                      : null}
                </span>
              </div>
            )}

            {error && (
              <p className="mt-2 text-[11px] text-red-300" role="alert">
                {error}
              </p>
            )}
            {!error && !busy && status && (
              <p className="mt-2 text-[11px] text-emerald-300/90" role="status">
                {status}
              </p>
            )}

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[10px] text-emerald-100/45">Ctrl+Enter to run</span>
              {busy ? (
                <button
                  type="button"
                  onClick={stopRun}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-red-500/20 px-2.5 text-xs font-medium text-red-200 ring-1 ring-red-400/30 hover:bg-red-500/30"
                >
                  <Square className="size-2.5 fill-current" aria-hidden />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void run()}
                  disabled={!prompt.trim()}
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-[#062014] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40",
                  )}
                >
                  Run
                  <ArrowUp className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
