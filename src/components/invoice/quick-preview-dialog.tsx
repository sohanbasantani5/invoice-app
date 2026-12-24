"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Dialog as D } from "@base-ui/react/dialog";
import { Download, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { getInvoicePreview } from "@/lib/actions/invoice-preview";
import type { PaperModel } from "@/lib/invoice/paper-model";
import { ScaledPaper } from "./preview/scaled-paper";
import { qrDataUrl, useQr } from "./preview/use-assets";
import type { PaperAssets } from "./preview/invoice-paper";
import { getTemplate } from "./templates/registry";

type PreviewData = { model: PaperModel; assets: PaperAssets };

/** Full read-only invoice preview opened from the /invoices row actions. */
export function QuickPreviewDialog({
  invoice,
  onClose,
}: {
  invoice: { id: string; number: string; client: string };
  onClose: () => void;
}) {
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const qr = useQr(data?.model.payment.upiText ?? null);

  useEffect(() => {
    let alive = true;
    getInvoicePreview(invoice.id)
      .then((result) => {
        if (!alive) return;
        if (result.ok) setData({ model: result.model, assets: result.assets });
        else setError(result.error);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError("Couldn't load the preview. Please try again.");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [invoice.id]);

  async function download() {
    if (!data) return;
    setDownloading(true);
    try {
      const qrUrl = data.model.payment.upiText ? await qrDataUrl(data.model.payment.upiText) : null;
      const { downloadInvoicePdf, pdfFileName } = await import("./pdf/download");
      await downloadInvoicePdf(
        data.model,
        { ...data.assets, qrDataUrl: qrUrl },
        pdfFileName(invoice.number, invoice.client),
        data.model.template_id,
      );
    } catch (e) {
      toast.error("Couldn't create the PDF. Try the print view instead.");
      console.error(e);
    } finally {
      setDownloading(false);
    }
  }

  const ViewTemplate = data ? getTemplate(data.model.template_id).preview : null;

  return (
    <D.Root open onOpenChange={(open) => !open && onClose()}>
      <D.Portal>
        <D.Backdrop className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <D.Popup
          data-lenis-prevent
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[94dvh] flex-col overflow-hidden rounded-t-2xl border border-white/20 bg-surface/95 shadow-float backdrop-blur-xl transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0 data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[min(960px,calc(100vw-32px))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:data-[ending-style]:translate-y-[-50%] sm:data-[ending-style]:scale-[0.98] sm:data-[starting-style]:translate-y-[-50%] sm:data-[starting-style]:scale-[0.98]"
        >
          <div className="flex items-center gap-3 border-b border-border/70 px-4 py-3">
            <div className="min-w-0 flex-1">
              <D.Title className="text-sm font-semibold">Quick preview</D.Title>
              <D.Description className="mt-0.5 truncate text-xs text-ink-3">
                {invoice.number} · {invoice.client}
              </D.Description>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void download()}
                disabled={!data || downloading}
                aria-label="Download PDF"
                title="Download PDF"
              >
                <Download aria-hidden />
                <span className="hidden sm:inline">{downloading ? "Preparing…" : "Download PDF"}</span>
              </Button>
              <Link
                href={`/invoices/${invoice.id}/edit`}
                onClick={onClose}
                className={buttonVariants({ variant: "primary", size: "sm" })}
                aria-label="Edit invoice"
                title="Edit invoice"
              >
                <Pencil aria-hidden />
                <span className="hidden sm:inline">Edit invoice</span>
              </Link>
              <D.Close
                aria-label="Close preview"
                title="Close"
                className="grid size-8 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-4 stroke-[1.5]" aria-hidden />
              </D.Close>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto bg-surface-2/70 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-6">
            {loading ? (
              <div className="grid h-[60dvh] place-items-center text-sm text-ink-3">Loading preview…</div>
            ) : error ? (
              <div className="grid h-[60dvh] place-items-center px-6 text-center text-sm text-ink-2">{error}</div>
            ) : data && ViewTemplate ? (
              <div className="mx-auto max-w-[820px]">
                <ScaledPaper>
                  <ViewTemplate model={data.model} assets={{ ...data.assets, qrDataUrl: qr }} />
                </ScaledPaper>
              </div>
            ) : null}
          </div>
        </D.Popup>
      </D.Portal>
    </D.Root>
  );
}
