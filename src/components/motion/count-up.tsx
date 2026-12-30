"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { formatMoney } from "@/lib/format";
import { booted } from "./boot";

/** Money that counts up from 0 on mount. The server render and reduced motion show the final value. */
export function CountUpMoney({ paise, currency = "INR", className }: { paise: number; currency?: string; className?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(() => (booted() ? 0 : paise));
  const at = useRef(0);
  useEffect(() => {
    const c = animate(at.current, paise, {
      duration: reduce ? 0 : 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        at.current = v;
        setShown(Math.round(v));
      },
    });
    return () => c.stop();
  }, [paise, reduce]);
  return <span className={className ? `tnum ${className}` : "tnum"}>{formatMoney(reduce ? paise : shown, currency)}</span>;
}