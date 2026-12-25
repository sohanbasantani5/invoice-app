"use client";

import { Dialog } from "./dialog";
import { Button } from "./button";

/**
 * In-app replacement for window.confirm(). Same modal as the rest of the app (themed for light and
 * dark, closes on Escape, the backdrop and the X), with a loading state while the action runs.
 * While `pending`, the dialog cannot be dismissed, so a half-finished action is never abandoned.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = "Keep",
  destructive = true,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** Shown on the confirm button while the action runs. */
  pendingLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (pending ? undefined : onOpenChange(o))} title={title} description={description}>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
          {cancelLabel}
        </Button>
        <Button variant={destructive ? "destructive" : "primary"} onClick={onConfirm} disabled={pending} autoFocus>
          {pending ? (pendingLabel ?? "Working…") : confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
