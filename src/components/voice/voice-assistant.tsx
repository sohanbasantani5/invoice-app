"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, Square } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import { parseCommand, type ShellVoiceAction, type VoiceAction } from "@/lib/voice/command-parser";
import { isFastPath } from "@/lib/voice/intent";
import { createSpeechProvider, UNSUPPORTED_MESSAGE, type SpeechProvider, type VoiceLanguage } from "@/lib/voice/speech-provider";
import { emitVoiceAction, readVoiceContext } from "@/lib/voice/voice-bus";
import { scrollPage } from "@/lib/voice/scroll";
import { getSidebarCollapsed, setSidebarCollapsed } from "@/components/shell/sidebar-state";

const NAV_LABEL: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/invoices": "Invoices",
  "/invoices/new": "New invoice",
  "/clients": "Clients",
  "/items": "Items",
  "/calendar": "Calendar",
  "/settings": "Settings",
};
const TAB_LABEL: Record<string, string> = {
  profile: "Profile",
  payments: "Payments",
  defaults: "Invoice defaults",
  email: "Email",
  account: "Account",
};
const NEEDS_EDITOR = "Open an invoice first";

function formatMs(ms: number) {
  return ms < 1 ? "<1ms" : `${Math.round(ms)}ms`;
}

/** Ask the intent brain; null means "use the local parser" (no key, offline, slow or nothing understood). */
async function askBrain(transcript: string): Promise<VoiceAction[] | null> {
  try {
    const res = await fetch("/api/voice/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, route: window.location.pathname, ...readVoiceContext() }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { fallback?: boolean; actions?: VoiceAction[] };
    return !data.fallback && data.actions?.length ? data.actions : null;
  } catch {
    return null;
  }
}

function navLabel(path: string): string {
  const [base, query] = path.split("?");
  const tab = query ? new URLSearchParams(query).get("tab") : null;
  if (tab && TAB_LABEL[tab]) return `Settings › ${TAB_LABEL[tab]}`;
  return NAV_LABEL[base] ?? base;
}

/** Top-center voice notch. Persistent in the authenticated layout; click to listen. */
export function VoiceAssistant() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const themeRef = useRef({ resolvedTheme, setTheme });
  useEffect(() => {
    themeRef.current = { resolvedTheme, setTheme };
  });
  const providerRef = useRef<SpeechProvider | null>(null);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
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
    (action: ShellVoiceAction): string => {
      switch (action.type) {
        case "navigate":
          router.push(action.path);
          return `Opening ${navLabel(action.path)}`;
        case "scroll":
          scrollPage(action.to);
          return `Scroll ${action.to}`;
        case "theme": {
          const next = action.mode === "toggle" ? (themeRef.current.resolvedTheme === "dark" ? "light" : "dark") : action.mode;
          themeRef.current.setTheme(next);
          return next === "dark" ? "Dark mode" : "Light mode";
        }
        case "sidebar": {
          const next = action.collapsed ?? !getSidebarCollapsed();
          setSidebarCollapsed(next);
          return next ? "Sidebar collapsed" : "Sidebar expanded";
        }
        case "unknown":
          return "Didn't catch that";
      }
    },
    [router],
  );

  // Commands run one after another, in the order they were spoken, even when one waits for the network.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const handleFinal = useCallback(
    (spoken: string) => {
      queue.current = queue.current.then(async () => {
        const t0 = performance.now();
        setText(spoken);
        const actions = (isFastPath(spoken) ? null : await askBrain(spoken)) ?? parseCommand(spoken);
        const ms = performance.now() - t0;
        if (!actions.length) return;
        const parts = actions.map((a) => {
          if (a.type === "navigate" || a.type === "scroll" || a.type === "theme" || a.type === "sidebar" || a.type === "unknown") return run(a);
          const result = emitVoiceAction(a);
          if (result?.message) return result.message;
          if (a.type === "select_calendar_date") {
            router.push(`/calendar?day=${a.day}`);
            return `Calendar, day ${a.day}`;
          }
          return NEEDS_EDITOR;
        });
        flash(setBadge, badgeTimer, `${parts.join(" · ")} · ${formatMs(ms)}`, 3500);
      }).catch(() => flash(setHint, hintTimer, "That command failed", 3000));
    },
    [run, flash, router],
  );
  useEffect(() => {
    const p = createSpeechProvider();
    providerRef.current = p;
    p.onInterim((t) => setText(t));
    p.onFinal((t) => handleFinal(t));
    p.onError((m) => flash(setHint, hintTimer, m, 3000));
    p.onStateChange((s) => {
      setListening(s !== "idle");
      setMuted(s === "paused");
      if (s !== "listening") setText("");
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
    setMuted(false);
  };
  const toggleMute = () => {
    const p = providerRef.current;
    if (!p) return;
    if (muted) p.resume();
    else p.pause();
  };
  const toggleLang = () => {
    const next: VoiceLanguage = lang === "en-IN" ? "hi-IN" : "en-IN";
    setLang(next);
    providerRef.current?.setLanguage(next);
  };

  const label = muted ? "Muted" : text || badge || "Listening…";

  return (
    <div className="pointer-events-none fixed top-0.5 left-1/2 z-50 -translate-x-1/2" data-voice-assistant>
      <div
        className={cn(
          "pointer-events-auto flex items-center rounded-full border border-emerald-400/20 bg-[#0d2e1e]/95 px-4 py-1.5 text-[#f1f8f3] shadow-lg backdrop-blur transition-all duration-200 ease-out",
          listening ? "min-w-[min(20rem,92vw)] max-w-[92vw] gap-3" : "gap-2",
        )}
      >
        {listening ? (
          <>
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", muted ? "bg-amber-400/80" : "animate-pulse bg-emerald-400")} />
            <span className={cn("min-w-0 flex-1 truncate text-xs", muted && "text-amber-200/90")} aria-live="polite">{label}</span>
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
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              aria-label={muted ? "Unmute microphone" : "Mute microphone"}
              title={muted ? "Muted. Click to resume" : "Click to mute"}
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-md hover:bg-white/20",
                muted ? "bg-amber-400/15 text-amber-300" : "bg-white/10 text-emerald-300",
              )}
            >
              {muted ? <MicOff aria-hidden className="size-3.5" /> : <Mic aria-hidden className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={end}
              aria-label="Stop listening"
              className="grid size-6 shrink-0 place-items-center rounded-md bg-white/10 hover:bg-white/20"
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
            {badge ? <span className="max-w-[70vw] truncate text-xs">{badge}</span> : null}
          </button>
        )}
      </div>
      {hint ? (
        <div role="status" className="pointer-events-none mt-1 rounded-md border border-emerald-400/20 bg-[#0d2e1e]/95 px-3 py-1 text-center text-xs text-[#f1f8f3] shadow-lg">
          {hint}
        </div>
      ) : null}
    </div>
  );
}