"use client";

import { useEffect, useRef } from "react";
import { subscribeVoiceActions, type VoiceActionHandler } from "./voice-bus";

/** Subscribe a component to voice actions for as long as it is mounted. */
export function useVoiceActions(handler: VoiceActionHandler) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => subscribeVoiceActions((a) => ref.current(a)), []);
}
