"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseCommand, type VoiceAction } from "@/lib/voice/command-parser";
import { createSpeechProvider, UNSUPPORTED_MESSAGE, type SpeechProvider, type VoiceLanguage } from "@/lib/voice/speech-provider";
import { emitVoiceAction } from "@/lib/voice/voice-bus";

const NAV_LABEL: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/invoices": "Invoices",
  "/invoices/new": "New invoice",
  "/clients": "Clients",
  "/settings": "Settings",
};
const NEEDS_EDITOR = "Open an invoice first";

function formatMs(ms: number) {
  return ms < 1 ? "<1ms" : `${Math.round(ms)}ms`;
}

/** Top-center voice notch. Persistent in the authenticated layout; click to listen. */
export function VoiceAssistant() {
  const router = useRouter();
  const providerRef = useRef<SpeechProvider | null>(null);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<VoiceLanguage>("en-IN");
  const [text, setText] = useState("");
  const [badge, setBadge] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const badgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((set: (v: string | null) => void, timer: { current: ReturnType<typeof setTimeout> | null }, msg: string, ms: number) => {
    set(msg);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => set(null), ms);
  }, []);

  const run = useCallback(
    (action: Extract<VoiceAction, { type: "navigate" | "unknown" }>): string => {
      switch (action.type) {
        case "navigate":
          router.push(action.path);
          return `Opening ${NAV_LABEL[action.path] ?? action.path}`;
        case "unknown":
          return "Didn't catch that";
      }
    },
    [router],
  );

  const handleFinal = useCallback(
    (spoken: string) => {
      const t0 = performance.now();
      const actions = parseCommand(spoken);
      const ms = performance.now() - t0;
      setText(spoken);
      if (!actions.length) return;
      const parts = actions.map((a) => {
        if (a.type === "navigate" || a.type === "unknown") return run(a);
        const result = emitVoiceAction(a);
        return result ? (result.message ?? "Done") : NEEDS_EDITOR;
      });
      flash(setBadge, badgeTimer, `${parts.join(" · ")} · ${formatMs(ms)}`, 3500);
    },
    [run, flash],
  );

  useEffect(() => {
    const p = createSpeechProvider();
    providerRef.current = p;
    p.onInterim((t) => setText(t));
    p.onFinal((t) => handleFinal(t));
    p.onError((m) => flash(setHint, hintTimer, m, 3000));
    p.onStateChange((s) => {
      setListening(s === "listening");
      if (s === "idle") setText("");
    });
    return () => p.stop();
  }, [handleFinal, flash]);

  const begin = () => {
    const p = providerRef.current;
    if (!p) return;
    if (!p.isSupported()) {
      flash(setHint, hintTimer, UNSUPPORTED_MESSAGE, 3000);
      return;
    }
    setBadge(null);
    p.start();
  };
  const end = () => {
    providerRef.current?.stop();
    setListening(false);
  };
  const toggleLang = () => {
    const next: VoiceLanguage = lang === "en-IN" ? "hi-IN" : "en-IN";
    setLang(next);
    providerRef.current?.setLanguage(next);
  };

  const label = text || badge || "Listening…";

  return (
    <div className="pointer-events-none fixed top-0 left-1/2 z-50 -translate-x-1/2" data-voice-assistant>
      <div
        className={cn(
          "pointer-events-auto flex items-center bg-neutral-950/95 text-white rounded-b-xl px-4 py-1.5 shadow-sm transition-all duration-200 ease-out",
          listening ? "min-w-[min(20rem,92vw)] max-w-[92vw] gap-3" : "gap-2",
        )}
      >
        {listening ? (
          <>
            <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
            <span className="min-w-0 flex-1 truncate text-xs" aria-live="polite">{label}</span>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={`Language ${lang === "en-IN" ? "English" : "Hindi"}, switch`}
              className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium tracking-wide hover:bg-white/20"
            >
              <span className={lang === "en-IN" ? "text-white" : "text-white/50"}>EN</span>
              <span className="text-white/40"> / </span>
              <span className={lang === "hi-IN" ? "text-white" : "text-white/50"}>HI</span>
            </button>
            <Mic aria-hidden className="size-3.5 shrink-0 text-emerald-400" />
            <button
              type="button"
              onClick={end}
              aria-label="Stop listening"
              className="grid size-5 shrink-0 place-items-center rounded-md bg-white/10 hover:bg-white/20"
            >
              <Square aria-hidden className="size-2.5 fill-current" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={begin}
            title="Click to use Voice (Hindi / English)"
            aria-label="Start voice assistant"
            className="flex items-center gap-2"
          >
            <Mic aria-hidden className="size-3.5" />
            {badge ? (
              <span className="max-w-[70vw] truncate text-xs">{badge}</span>
            ) : (
              <span aria-hidden className="flex items-end gap-0.5">
                <i className="h-1 w-0.5 rounded bg-white/60" />
                <i className="h-2 w-0.5 rounded bg-white/60" />
                <i className="h-1 w-0.5 rounded bg-white/60" />
              </span>
            )}
          </button>
        )}
      </div>
      {hint ? (
        <div role="status" className="pointer-events-none mt-1 rounded-md bg-neutral-950/95 px-3 py-1 text-center text-xs text-white shadow-sm">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
