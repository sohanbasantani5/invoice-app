import type { EditorVoiceAction } from "./command-parser";

/** A handler returns a short human message for the notch badge (e.g. "Added 3 items"). */
export type VoiceActionHandler = (action: EditorVoiceAction) => string | void;
export type VoiceActionResult = { ok: true; message: string | null };

const handlers = new Set<VoiceActionHandler>();

/** Subscribe to editor actions. Returns an unsubscribe function. */
export function subscribeVoiceActions(handler: VoiceActionHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** Deliver an action to subscribers. Returns null when nobody is listening (no editor open). */
export function emitVoiceAction(action: EditorVoiceAction): VoiceActionResult | null {
  if (handlers.size === 0) return null;
  let message: string | null = null;
  for (const h of [...handlers]) {
    const m = h(action);
    if (typeof m === "string" && message == null) message = m;
  }
  return { ok: true, message };
}
