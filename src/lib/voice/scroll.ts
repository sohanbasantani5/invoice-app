/** Smooth-scroll helpers for the voice "scroll down / scroll top" commands. */

export const SCROLL_STEP = 450;

function canScrollY(el: Element): boolean {
  const s = getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4;
}

/** The pane to scroll: an element marked data-voice-scroll, else the window (null), else the largest scrollable pane inside <main>. */
export function findScrollTarget(root: ParentNode = document): HTMLElement | null {
  const marked = root.querySelector<HTMLElement>("[data-voice-scroll]");
  if (marked && marked.scrollHeight > marked.clientHeight + 4) return marked;
  if (document.documentElement.scrollHeight > window.innerHeight + 4) return null;
  const main = root.querySelector("main") ?? root;
  let best: HTMLElement | null = null;
  for (const el of main.querySelectorAll<HTMLElement>("*")) {
    if (canScrollY(el) && el.clientHeight > 200 && (!best || el.clientHeight > best.clientHeight)) best = el;
  }
  return best;
}

export function scrollPage(to: "up" | "down" | "top" | "bottom"): void {
  const pane = findScrollTarget();
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const max = pane ? pane.scrollHeight - pane.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
  const cur = pane ? pane.scrollTop : window.scrollY;
  const top = to === "top" ? 0 : to === "bottom" ? max : Math.min(max, Math.max(0, cur + (to === "down" ? SCROLL_STEP : -SCROLL_STEP)));
  if (pane) pane.scrollTo({ top, behavior });
  else window.scrollTo({ top, behavior });
}