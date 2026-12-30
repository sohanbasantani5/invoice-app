"use client";

import { useEffect, useRef } from "react";
import { provideVoiceContext, subscribeVoiceActions, type VoiceActionHandler, type VoiceContext } from "./voice-bus";

/** Subscribe a component to voice actions for as long as it is mounted. */
export function useVoiceActions(handler: VoiceActionHandler) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => subscribeVoiceActions((a) => ref.current(a)), []);
}

/** Offer the page's clients and line items to the intent brain while mounted. */
export function useVoiceContext(read: () => VoiceContext) {
  const ref = useRef(read);
  useEffect(() => {
    ref.current = read;
  });
  useEffect(() => provideVoiceContext(() => ref.current()), []);
}