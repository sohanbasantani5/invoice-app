"use server";

import { getProfile, getUser } from "@/lib/auth/server";
import { brandingUrls } from "@/lib/invoice/load";
import { calcDocument, rowToDocument, sellerFromProfile } from "@/lib/invoice/document";
import { buildPaperModel, type PaperModel } from "@/lib/invoice/paper-model";
import type { PaperAssets } from "@/components/invoice/preview/invoice-paper";
import type { SellerSnapshot } from "@/lib/invoice/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InvoicePreviewResult =
  | { ok: true; model: PaperModel; assets: PaperAssets }
  | { ok: false; error: string };

/** Read-only data for the list's quick-preview modal. RLS limits rows to the signed-in user. */
export async function getInvoicePreview(id: string): Promise<InvoicePreviewResult> {
  if (!UUID.test(id)) return { ok: false, error: "Invalid invoice." };
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const [{ profile }, { data: row }, { data: items }] = await Promise.all([
    getProfile(),
    supabase.from("invoices").select("*").eq("id", id).maybeSingle(),
    supabase.from("invoice_items").select("*").eq("invoice_id", id),
  ]);
  if (!row) return { ok: false, error: "Invoice not found." };

  // Match the saved-invoice page: drafts follow the current profile; issued invoices keep their snapshot.
  const seller: SellerSnapshot =
    row.status === "draft" ? sellerFromProfile(profile) : { ...sellerFromProfile(null), ...(row.seller as SellerSnapshot) };
  const doc = { ...rowToDocument(row, items ?? []), seller };
  const model = buildPaperModel(doc, calcDocument(doc));
  const assets = await brandingUrls(supabase, seller);
  return { ok: true, model, assets };
}
