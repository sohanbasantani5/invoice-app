"use client";

import { useEffect } from "react";
import { AnimatePresence, type Variants } from "motion/react";
import * as m from "motion/react-m";
import { booted, markBooted } from "./boot";

export const E_OUT = [0.22, 1, 0.36, 1] as const;
export const E_P4 = [0.16, 1, 0.3, 1] as const;

export const viewV: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.02 } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.15 } },
};
export const cardV: Variants = {
  hidden: { opacity: 0, y: 14, scale: 0.985 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: E_P4 } },
};
export const rowV: Variants = {
  hidden: { opacity: 0, x: -10 },
  show: { opacity: 1, x: 0, transition: { duration: 0.3, ease: E_OUT } },
};

/**
 * The first page load is shown as the server rendered it (starting at opacity 0 would hide it until
 * JavaScript runs). Animations play for everything mounted after that.
 */
const start = () => (booted() ? "hidden" : false);

const TAGS = { div: m.div, header: m.header, section: m.section, ul: m.ul, li: m.li, tbody: m.tbody, tr: m.tr } as const;
type Tag = keyof typeof TAGS;
type Props = React.HTMLAttributes<HTMLElement> & { as?: Tag; children?: React.ReactNode };

/** Container that reveals its Rise / Row children one after another. */
export function Stagger({ as = "div", children, ...rest }: Props) {
  const El = TAGS[as] as typeof m.div;
  useEffect(markBooted, []);
  return (
    <El variants={viewV} initial={start()} animate="show" {...(rest as object)}>
      {children}
    </El>
  );
}

export function Rise({ as = "div", children, ...rest }: Props) {
  const El = TAGS[as] as typeof m.div;
  return (
    <El variants={cardV} {...(rest as object)}>
      {children}
    </El>
  );
}

export function Row({ as = "li", children, ...rest }: Props) {
  const El = TAGS[as] as typeof m.li;
  return (
    <El variants={rowV} {...(rest as object)}>
      {children}
    </El>
  );
}

/** Crossfade and rise between panels identified by `id`. */
export function PanelSwap({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={booted()}>
      <m.div key={id} className={className} variants={viewV} initial="hidden" animate="show" exit="exit">
        {children}
      </m.div>
    </AnimatePresence>
  );
}
