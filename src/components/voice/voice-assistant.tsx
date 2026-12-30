"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, Square } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import type { ShellVoiceAction } from "@/lib/voice/command-parser";
import { VoiceAgent } from "@/lib/voice/agent";
import { createSpeaker } from "@/lib/voice/speak";
import { createSpeechProvider } from "@/lib/voice/fallback-provider";
import { UNSUPPORTED_MESSAGE, type SpeechProvider, type VoiceLanguage } from "@/lib/voice/speech-provider";
import { readVoiceContext } from "@/lib/voice/voice-bus";
import { STOP_VOICE_EVENT } from "@/lib/voice/section-events";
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
  // The mic is paused by us while a spoken cue plays; that is not the user's Mute.
  const selfPaused = useRef(false);
  const userMuted = useRef(false);
  const speakerRef = useRef<ReturnType<typeof createSpeaker> | null>(null);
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

  const agentRef = useRef<VoiceAgent | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const agent = new VoiceAgent({ shell: run, push: (path) => router.push(path), thinking: () => setText("Thinking…"), waiting: setWaiting, speak: (t) => speakerRef.current?.speak(t) });
    agentRef.current = agent;
    const note = (e: Event) => agent.noteEdit(e.target);
    document.addEventListener("input", note, true);
    document.addEventListener("change", note, true);
    return () => {
      document.removeEventListener("input", note, true);
      document.removeEventListener("change", note, true);
      agent.reset();
    };
  }, [run, router]);

  // Commands run one after another, in the order they were spoken, even when one waits for the network.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const handleFinal = useCallback(
    (spoken: string) => {
      queue.current = queue.current
        .then(async () => {
          const agent = agentRef.current;
          if (!agent) return;
          setText(spoken);
          const message = await agent.handle(spoken);
          setText("");
          flash(setBadge, badgeTimer, message, 5500);
        })
        .catch(() => {
          agentRef.current?.reset();
          flash(setHint, hintTimer, "That command failed", 3000);
        });
    },
    [flash],
  );
  useEffect(() => {
    const p = createSpeechProvider(() => readVoiceContext().savedClients);
    providerRef.current = p;
    speakerRef.current = createSpeaker({
      pause: () => {
        if (userMuted.current || selfPaused.current) return;
        selfPaused.current = true;
        p.pause();
      },
      resume: () => {
        if (!selfPaused.current) return;
        selfPaused.current = false;
        p.resume();
      },
    });
    p.onInterim((t) => setText(t));
    p.onFinal((t) => handleFinal(t));
    p.onError((m) => flash(setHint, hintTimer, m, 3000));
    p.onNotice((m) => flash(setHint, hintTimer, m, 3000));
    p.onStateChange((s) => {
      setListening(s !== "idle");
      userMuted.current = s === "paused" && !selfPaused.current;
      setMuted(userMuted.current);
      if (s !== "listening") setText("");
      if (s === "idle") {
        agentRef.current?.reset();
        setWaiting(false);
      }
    });
    const onExternalStop = () => {
      speakerRef.current?.cancel();
      selfPaused.current = false;
      p.stop();
    };
    document.addEventListener(STOP_VOICE_EVENT, onExternalStop);
    return () => {
      document.removeEventListener(STOP_VOICE_EVENT, onExternalStop);
      speakerRef.current?.cancel();
      p.stop();
    };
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
    speakerRef.current?.cancel();
    selfPaused.current = false;
    providerRef.current?.stop();
    setListening(false);
    setMuted(false);
  };
  const toggleMute = () => {
    if (selfPaused.current) {
      // Muting while the cue plays: stop talking and stay muted.
      speakerRef.current?.cancel();
      selfPaused.current = false;
      userMuted.current = true;
      setMuted(true);
      return;
    }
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

  const label = muted ? "Muted" : text || (waiting ? "Which one?" : "Listening…");

  return (
    <div data-voice-assistant>
      <div className="pointer-events-none fixed top-0.5 left-1/2 z-50 -translate-x-1/2">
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
                      </button>
        )}
      </div>
      </div>
      {hint || badge ? (
        <div role="status" className="pointer-events-none fixed z-50 bottom-20 left-1/2 w-max max-w-[min(30rem,92vw)] -translate-x-1/2 rounded-xl border border-emerald-400/20 bg-[#0d2e1e]/95 px-4 py-2 text-center text-xs text-[#f1f8f3] shadow-lg lg:bottom-6">
          {hint ?? badge}
        </div>
      ) : null}
    </div>
  );
}