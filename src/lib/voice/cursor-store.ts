/** State of the on-screen agent cursor. A tiny external store so nothing else re-renders when it moves. */
export type CursorState = {
  visible: boolean;
  x: number;
  y: number;
  message: string;
  label: string;
  fast: boolean;
  waiting: boolean;
  options: string[];
  ring: { x: number; y: number; width: number; height: number } | null;
  tap: number;
};

const HIDDEN: CursorState = { visible: false, x: 0, y: 0, message: "", label: "Voice", fast: false, waiting: false, options: [], ring: null, tap: 0 };
let state = HIDDEN;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<CursorState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function cancelTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

export const cursor = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  get: () => state,
  server: () => HIDDEN,
  moveTo(rect: { left: number; top: number; width: number; height: number }, message: string, opts?: { label?: string; fast?: boolean }) {
    cancelTimer();
    set({
      visible: true,
      waiting: false,
      options: [],
      message,
      label: opts?.label ?? "Voice",
      fast: opts?.fast ?? false,
      x: rect.left + Math.min(rect.width / 2, 160),
      y: rect.top + rect.height / 2,
      ring: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    });
  },
  tap() {
    set({ tap: state.tap + 1 });
  },
  wait(message: string, options: string[]) {
    cancelTimer();
    set({ visible: true, waiting: true, message, options, ring: null });
  },
  done(message = "Done") {
    if (!state.visible) return;
    cancelTimer();
    set({ message, waiting: false, options: [], ring: null });
    timer = setTimeout(() => set({ visible: false }), 900);
  },
  /** A short glide in the direction of a voice scroll. */
  scroll(to: "up" | "down" | "top" | "bottom") {
    const down = to === "down" || to === "bottom";
    const x = window.innerWidth * 0.6;
    cancelTimer();
    set({ visible: true, waiting: false, options: [], ring: null, message: `Scrolling ${down ? "down" : "up"}`, x, y: window.innerHeight * (down ? 0.65 : 0.35), tap: state.tap + 1 });
    timer = setTimeout(() => set({ visible: false }), 900);
  },
  /** Keep the ring and a message on the target for a few seconds (e.g. "Click here to choose your file"). */
  hold(message: string, ms = 6000) {
    cancelTimer();
    set({ visible: true, waiting: false, options: [], message });
    timer = setTimeout(() => set({ visible: false, ring: null }), ms);
  },
  hide() {
    cancelTimer();
    set({ visible: false, waiting: false, options: [], ring: null, label: "Voice", fast: false });
  },
};
