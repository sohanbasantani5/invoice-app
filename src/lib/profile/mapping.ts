// Pure helpers for business profiles: column mapping between the legacy `profiles` row and
// `business_profiles`, and the SQL scope used by the DB client. No database access here.

import type { GstStatus, ProfileRow, TemplateAccent } from "@/types/database";
import { stateName } from "@/lib/india/states";

export const ACTIVE_PROFILE_COOKIE = "active_profile_id";

export type BusinessProfileRow = {
  id: string;
  user_id: string;
  profile_label: string;
  business_name: string;
  legal_name: string | null;
  gst_status: GstStatus;
  gstin: string | null;
  pan: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  ifsc: string | null;
  bank_branch: string | null;
  upi_id: string | null;
  logo_url: string | null;
  signature_url: string | null;
  signatory_designation: string | null;
  default_template_id: string | null;
  invoice_prefix: string | null;
  next_invoice_number: number | null;
  default_due_days: number;
  default_notes: string | null;
  default_terms: string | null;
  round_off_default: boolean;
  template_accent: TemplateAccent;
  show_logo: boolean;
  /** Print the business email in the FROM header on standard invoices. Missing = off. */
  show_seller_email?: boolean;
  /** Print the business phone in the FROM header on standard invoices. Missing = off. */
  show_seller_phone?: boolean;
  is_default: boolean | null;
  created_at: string;
  updated_at: string;
};

/** What the profile switcher needs to draw one profile. */
export type ProfileSummary = {
  id: string;
  label: string;
  businessName: string;
  gstin: string | null;
  /** Needed to decide whether the GSTIN may be shown (see visibleGstin). */
  gstStatus: GstStatus;
  isDefault: boolean;
  logoUrl: string | null;
  defaultTemplateId: string;
  invoicePrefix: string;
  /** Login this profile belongs to (a linked login when it differs from the signed-in user). */
  ownerUserId: string;
  ownerEmail: string | null;
};

/** Scope applied to invoices / clients / items. The default profile also sees rows saved before profiles existed. */
export type ProfileScope = { id: string; includeNull: boolean };
export const PROFILE_SCOPED_TABLES = ["invoices", "clients", "items"] as const;

/** ProfileRow field → business_profiles column, for every field that belongs to one business. */
const FIELD_MAP = {
  business_name: "business_name",
  legal_name: "legal_name",
  email: "email",
  phone: "phone",
  address_line1: "address_line1",
  address_line2: "address_line2",
  city: "city",
  state_code: "state_code",
  pincode: "pincode",
  gst_status: "gst_status",
  gstin: "gstin",
  pan: "pan",
  bank_name: "bank_name",
  bank_account_name: "account_name",
  bank_account_number: "account_number",
  bank_ifsc: "ifsc",
  bank_branch: "bank_branch",
  upi_id: "upi_id",
  logo_path: "logo_url",
  signature_path: "signature_url",
  signatory_designation: "signatory_designation",
  default_template_id: "default_template_id",
  invoice_prefix: "invoice_prefix",
  default_due_days: "default_due_days",
  default_notes: "default_notes",
  default_terms: "default_terms",
  round_off_default: "round_off_default",
  template_accent: "template_accent",
  show_logo: "show_logo",
  show_seller_email: "show_seller_email",
  show_seller_phone: "show_seller_phone",
} as const satisfies Partial<Record<keyof ProfileRow, keyof BusinessProfileRow>>;

type ProfileField = keyof typeof FIELD_MAP;
export const PROFILE_FIELDS = Object.keys(FIELD_MAP) as ProfileField[];

/** Settings values (ProfileRow names) → { business: columns for business_profiles, user: the rest (stay in profiles) }. */
export function splitProfileValues(values: Partial<ProfileRow>): {
  business: Partial<BusinessProfileRow>;
  user: Partial<ProfileRow>;
} {
  const business: Record<string, unknown> = {};
  const user: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || k === "user_id") continue;
    const col = (FIELD_MAP as Record<string, string>)[k];
    if (col) business[col] = v;
    else user[k] = v;
  }
  if ("state_code" in business) business.state = business.state_code ? stateName(String(business.state_code)) || null : null;
  if ("business_name" in business) {
    const name = String(business.business_name ?? "").trim();
    if (name) business.business_name = name;
    else delete business.business_name; // NOT NULL column: keep the previous name
  }
  return { business: business as Partial<BusinessProfileRow>, user: user as Partial<ProfileRow> };
}

/** business_profiles columns → the matching legacy `profiles` fields (used to keep the default profile in sync). */
export function legacyFromBusiness(cols: Partial<BusinessProfileRow>): Partial<ProfileRow> {
  const out: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(FIELD_MAP)) {
    if (col in cols) out[field] = cols[col as keyof BusinessProfileRow];
  }
  return out as Partial<ProfileRow>;
}

/** Legacy settings row → columns for a new default business profile. */
export function businessFromLegacy(p: Partial<ProfileRow> | null): Partial<BusinessProfileRow> {
  const out: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(FIELD_MAP)) {
    const v = p?.[field as ProfileField];
    if (v !== undefined && v !== null) out[col] = typeof v === "string" ? v.trim() : v;
  }
  const name = (p?.business_name ?? "").trim() || (p?.legal_name ?? "").trim();
  out.business_name = name || "My business";
  out.profile_label = name || "Personal";
  out.state = p?.state_code ? stateName(p.state_code.trim()) || null : null;
  return out as Partial<BusinessProfileRow>;
}

/**
 * The legacy settings row as the rest of the app expects it, with every business field taken from the
 * active profile. User-level fields (email wording, onboarding) stay from the legacy row.
 */
export function overlayProfile(legacy: ProfileRow, bp: BusinessProfileRow): ProfileRow {
  const out: Record<string, unknown> = { ...legacy };
  for (const [field, col] of Object.entries(FIELD_MAP)) {
    const v = bp[col as keyof BusinessProfileRow];
    out[field] = v === undefined ? out[field] : v;
  }
  out.invoice_prefix = bp.invoice_prefix || legacy.invoice_prefix || "INV";
  out.default_template_id = bp.default_template_id || "default";
  out.gst_status = bp.gst_status || legacy.gst_status || "unregistered";
  return out as ProfileRow;
}

/**
 * The GSTIN a business may show, anywhere it is displayed. A business that is not GST-registered
 * never shows one, even when an old value is still stored. Blank values count as none.
 */
export function visibleGstin(gstStatus: GstStatus | null | undefined, gstin: string | null | undefined): string | null {
  if (gstStatus === "unregistered") return null;
  const value = (gstin ?? "").trim();
  return value === "" ? null : value;
}

export function summarize(bp: BusinessProfileRow & { owner_email?: string | null }, logoUrl: string | null = null): ProfileSummary {
  return {
    id: bp.id,
    label: bp.profile_label,
    businessName: bp.business_name,
    gstin: visibleGstin(bp.gst_status, bp.gstin),
    gstStatus: bp.gst_status,
    isDefault: Boolean(bp.is_default),
    logoUrl,
    defaultTemplateId: bp.default_template_id || "default",
    invoicePrefix: bp.invoice_prefix || "INV",
    ownerUserId: bp.user_id,
    ownerEmail: bp.owner_email ?? null,
  };
}

/** Pick the active profile: the cookie's if it is one of this user's, else the default, else the oldest. */
export function pickActive<T extends { id: string; is_default: boolean | null; created_at: string }>(
  profiles: T[],
  cookieId: string | null | undefined,
): T | null {
  if (profiles.length === 0) return null;
  return (
    (cookieId ? profiles.find((p) => p.id === cookieId) : undefined) ??
    profiles.find((p) => p.is_default) ??
    [...profiles].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0]
  );
}

/** Invoice prefix for a new profile: letters/digits from its label, unique among this user's prefixes, ≤ 8 chars. */
export function derivePrefix(label: string, taken: string[]): string {
  const words = label.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const initials = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "");
  const base = (initials.length >= 2 ? initials : (words[0] ?? "INV")).slice(0, 6) || "INV";
  const used = new Set(taken.map((t) => t.toUpperCase()));
  if (!used.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const c = `${base.slice(0, 8 - String(i).length)}${i}`;
    if (!used.has(c)) return c;
  }
  return `${base.slice(0, 4)}${Date.now() % 10000}`;
}

/** Two-letter monogram for a profile without a logo. */
export function monogram(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** SQL for the profile scope; pushes its parameter and returns the clause. */
export function profileScopeClause(scope: ProfileScope, params: unknown[], table: string = "invoices"): string {
  params.push(scope.id);
  const p = `$${params.length}`;
  const own = scope.includeNull ? `(profile_id = ${p} OR profile_id IS NULL)` : `profile_id = ${p}`;
  // Invoice lines and payments have no profile column: they follow their invoice.
  if ((PROFILE_CHILD_TABLES as readonly string[]).includes(table)) return `invoice_id IN (SELECT id FROM public.invoices WHERE ${own})`;
  return own;
}

/** Tables that belong to a profile through their invoice. */
export const PROFILE_CHILD_TABLES = ["invoice_items", "payments"] as const;
