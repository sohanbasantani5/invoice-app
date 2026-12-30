/** Smooth-scroll helpers for the voice "scroll down / scroll top" commands. */

export const SCROLL_STEP = 450;

function canScrollY(el: Element): boolean {
  const s = getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4;
}

/** The pane to scroll: an element marked data-voice-scroll, else the window (null), else the largest scrollable pane inside <main>. */
/** The scrollable part of an open popup, dropdown or gallery; null when nothing like that is open. */
export function scrollableLayer(root: ParentNode = document): HTMLElement | null {
  const layers = [...root.querySelectorAll<HTMLElement>('[data-voice-scroll], dialog[open], [role="dialog"], [role="listbox"], [role="menu"]')].reverse();
  for (const layer of layers) {
    const pane = [layer, ...layer.querySelectorAll<HTMLElement>("*")].find((el) => canScrollY(el));
    if (pane) return pane;
  }
  return null;
}

export function findScrollTarget(root: ParentNode = document): HTMLElement | null {
  // An open popup, dropdown or gallery wins over the page behind it (last opened is last in the DOM).
  const layers = [...root.querySelectorAll<HTMLElement>('[data-voice-scroll], dialog[open], [role="dialog"], [role="listbox"], [role="menu"]')].reverse();
  for (const layer of layers) {
    const pane = [layer, ...layer.querySelectorAll<HTMLElement>("*")].find((el) => canScrollY(el));
    if (pane) return pane;
  }
  if (document.documentElement.scrollHeight > window.innerHeight + 4) return null;
  const main = root.querySelector("main") ?? root;
  let best: HTMLElement | null = null;
  for (const el of main.querySelectorAll<HTMLElement>("*")) {
    if (canScrollY(el) && el.clientHeight > 200 && (!best || el.clientHeight > best.clientHeight)) best = el;
  }
  return best;
}

export function scrollPage(to: "up" | "down" | "top" | "bottom", step = SCROLL_STEP): void {
  const pane = findScrollTarget();
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const max = pane ? pane.scrollHeight - pane.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
  const cur = pane ? pane.scrollTop : window.scrollY;
  const top = to === "top" ? 0 : to === "bottom" ? max : Math.min(max, Math.max(0, cur + (to === "down" ? 1 : -1) * (pane ? Math.min(step, pane.clientHeight * 0.8) : step)));
  if (pane) pane.scrollTo({ top, behavior });
  else window.scrollTo({ top, behavior });
}