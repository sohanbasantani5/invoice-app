import "server-only";
import type { PaymentMethod, ProfileRow } from "@/types/database";
import type { SellerSnapshot } from "./types";
import type { EmailConfig } from "./email";
import { financialYear, formatInvoiceNumber } from "./numbering";
import { resolveBrandingAssets } from "@/lib/pdf/images";
import { peekInvoiceSequence } from "@/lib/profile/active-profile";
import type { BusinessProfileRow } from "@/lib/profile/mapping";
import { isAvatarRef } from "@/lib/profile/avatar-ref";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the data client's query builder is untyped here
type DB = any;

/**
 * Logo and signature for the preview and PDF. Signed (1h) /api/branding URLs are resolved on the server
 * to data: URIs, so the PDF never depends on a relative URL or private-blob auth in the browser.
 * An image that can't be inlined keeps its signed URL; one that fails entirely is simply hidden.
 */
export async function brandingUrls(supabase: DB, seller: SellerSnapshot) {
  const sign = async (p: string | null | undefined) =>
    p && !isAvatarRef(p) ? ((await supabase.storage.from("branding").createSignedUrl(p, 3600)).data?.signedUrl ?? null) : null;
  const [logoUrl, signatureUrl] = await Promise.all([
    seller.show_logo === false ? null : sign(seller.logo_path),
    sign(seller.signature_path),
  ]);
  return resolveBrandingAssets({ logoUrl, signatureUrl });
}

/** The number the next saved invoice will most likely get (the final one is assigned on save). */
export async function proposedNumber(
  supabase: DB,
  profile: ProfileRow | null,
  issueDate: string,
  active?: { userId: string; profile: BusinessProfileRow } | null,
) {
  const fy = financialYear(issueDate);
  // With business profiles every profile numbers on its own.
  if (active) return formatInvoiceNumber(profile?.invoice_prefix ?? "INV", fy, await peekInvoiceSequence(active.userId, active.profile, fy));
  const [{ data: counter }, { data: last }] = await Promise.all([
    supabase.from("invoice_counters").select("last_seq").eq("financial_year", fy).maybeSingle(),
    supabase
      .from("invoices")
      .select("sequence")
      .eq("financial_year", fy)
      .not("sequence", "is", null)
      .order("sequence", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const next = Math.max(counter?.last_seq ?? 0, last?.sequence ?? 0) + 1;
  return formatInvoiceNumber(profile?.invoice_prefix ?? "INV", fy, next);
}

/** Clients (most recently invoiced first, then A→Z) and the item library ordered for autocomplete (use_count, then recency). */
export async function editorLists(supabase: DB) {
  const [{ data: clients }, { data: items }, { data: recent }] = await Promise.all([
    supabase.from("clients").select("*").order("name"),
    supabase
      .from("items")
      .select("*")
      .order("use_count", { ascending: false })
      .order("last_used_at", { ascending: false, nullsFirst: false })
      .limit(500),
    supabase.from("invoices").select("client_id").not("client_id", "is", null).order("created_at", { ascending: false }).limit(300),
  ]);
  const rank = new Map<string, number>();
  for (const r of (recent ?? []) as { client_id: string }[]) if (!rank.has(r.client_id)) rank.set(r.client_id, rank.size);
  const byRecent = [...(clients ?? [])].sort((a: { id: string; name: string }, b: { id: string; name: string }) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.name.localeCompare(b.name));
  return { clients: byRecent, items: items ?? [] };
}

/** The method on the most recent payment, so "Paid" defaults to what the user last used. */
export async function lastPaymentMethod(supabase: DB): Promise<PaymentMethod> {
  const { data } = await supabase.from("payments").select("method").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data?.method ?? "upi";
}

/** The connected Gmail address (RLS: own row only), or null. */
export async function connectedGmail(supabase: DB): Promise<string | null> {
  const { data } = await supabase.from("gmail_connections").select("email").maybeSingle();
  return data?.email ?? null;
}

export function emailConfig(user: { id: string; email: string | null }, profile: ProfileRow | null, gmailEmail: string | null): EmailConfig {
  return {
    userId: user.id,
    authuser: profile?.email ?? user.email ?? null,
    gmailEmail,
    templates: {
      subject: profile?.email_subject_template ?? null,
      body: profile?.email_body_template ?? null,
      bodyFallback: profile?.email_body_fallback_template ?? null,
    },
  };
}
