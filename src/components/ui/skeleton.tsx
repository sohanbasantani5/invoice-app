import { cn } from "@/lib/utils";

/** Thin grey bar placeholder. No spinners on full pages. Fades in after a short delay, so a fast navigation never flashes it. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton-in animate-pulse rounded-md bg-surface-2", className)} />;
}