import "server-only";

// Which business profile ("workspace") the signed-in user is working in.
// The choice lives in the HTTP-only `active_profile_id` cookie and is always re-checked against the
// user's own profiles, so a forged cookie can only ever fall back to the user's default profile.

import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/pool";
import type { ProfileRow } from "@/types/database";
import {
  ACTIVE_PROFILE_COOKIE,
  businessFromLegacy,
  legacyFromBusiness,
  pickActive,
  type BusinessProfileRow,
  type ProfileScope,
} from "./mapping";

export type ActiveProfileResult = {
  activeProfile: BusinessProfileRow | null;
  allProfiles: BusinessProfileRow[];
  /** False when the business_profiles migration hasn't been applied: the app then behaves as before. */
  available: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listProfiles(userId: string): Promise<BusinessProfileRow[]> {
  const res = await getPool().query<BusinessProfileRow>(
    "SELECT * FROM public.business_profiles WHERE user_id = $1 ORDER BY is_default DESC NULLS LAST, created_at ASC",
    [userId],
  );
  return res.rows;
}

/** Creates the user's default profile from their existing settings (no-op if one exists). */
export async function ensureDefaultProfile(userId: string, legacy: Partial<ProfileRow> | null): Promise<void> {
  const cols = { ...businessFromLegacy(legacy), user_id: userId, is_default: true } as Record<string, unknown>;
  const keys = Object.keys(cols);
  await getPool().query(
    `INSERT INTO public.business_profiles (${keys.map((k) => `"${k}"`).join(", ")})
     SELECT ${keys.map((_, i) => `$${i + 1}`).join(", ")}
     WHERE NOT EXISTS (SELECT 1 FROM public.business_profiles WHERE user_id = $${keys.length + 1})
     ON CONFLICT DO NOTHING`,
    [...keys.map((k) => cols[k]), userId],
  );
  // Anything saved before profiles existed belongs to the default profile.
  await getPool().query(
    `WITH d AS (SELECT id FROM public.business_profiles WHERE user_id = $1 AND is_default LIMIT 1)
     , i AS (UPDATE public.invoices SET profile_id = (SELECT id FROM d) WHERE user_id::text = $1 AND profile_id IS NULL AND EXISTS (SELECT 1 FROM d) RETURNING 1)
     , c AS (UPDATE public.clients  SET profile_id = (SELECT id FROM d) WHERE user_id::text = $1 AND profile_id IS NULL AND EXISTS (SELECT 1 FROM d) RETURNING 1)
     UPDATE public.items SET profile_id = (SELECT id FROM d) WHERE user_id::text = $1 AND profile_id IS NULL AND EXISTS (SELECT 1 FROM d)`,
    [userId],
  );
}

export async function readActiveProfileCookie(): Promise<string | null> {
  try {
    const v = (await cookies()).get(ACTIVE_PROFILE_COOKIE)?.value ?? null;
    return v && UUID.test(v) ? v : null;
  } catch {
    return null; // outside a request (tests, build)
  }
}

/**
 * The active profile plus all of the user's profiles. A user with settings but no profile yet
 * (first visit after the migration, or a brand-new account) gets a default profile created here.
 */
export async function getActiveProfile(userId: string, legacy: ProfileRow | null): Promise<ActiveProfileResult> {
  let allProfiles: BusinessProfileRow[];
  try {
    allProfiles = await listProfiles(userId);
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "42P01") return { activeProfile: null, allProfiles: [], available: false };
    throw err;
  }
  if (allProfiles.length === 0) {
    if (!legacy) return { activeProfile: null, allProfiles: [], available: true }; // onboarding writes settings first
    await ensureDefaultProfile(userId, legacy);
    allProfiles = await listProfiles(userId);
  }
  const activeProfile = pickActive(allProfiles, await readActiveProfileCookie());
  return { activeProfile, allProfiles, available: true };
}

export function scopeFor(active: BusinessProfileRow | null): ProfileScope | undefined {
  return active ? { id: active.id, includeNull: Boolean(active.is_default) } : undefined;
}

/**
 * Reserve the next invoice sequence for this profile and financial year. Serialized per
 * (user, profile, year) with a transaction-scoped advisory lock, so two tabs never get the same number.
 * The default profile also keeps the legacy invoice_counters row moving, exactly like before.
 */
export async function reserveInvoiceSequence(userId: string, profile: BusinessProfileRow, fy: string): Promise<number> {
  const client: PoolClient = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`invoice-seq:${userId}:${profile.id}:${fy}`]);
    const { rows } = await client.query<{ max: number }>(
      `SELECT coalesce(max(sequence), 0)::int AS max FROM public.invoices
       WHERE user_id::text = $1 AND financial_year = $2 AND (profile_id = $3 OR ($4 AND profile_id IS NULL))`,
      [userId, fy, profile.id, Boolean(profile.is_default)],
    );
    let seq = (rows[0]?.max ?? 0) + 1;
    if (profile.is_default) {
      const c = await client.query<{ last_seq: number }>(
        `INSERT INTO public.invoice_counters AS c (user_id, financial_year, last_seq) VALUES ($1::uuid, $2, $3)
         ON CONFLICT (user_id, financial_year) DO UPDATE SET last_seq = greatest(c.last_seq + 1, $3)
         RETURNING last_seq`,
        [userId, fy, seq],
      );
      seq = Number(c.rows[0].last_seq);
    }
    await client.query("UPDATE public.business_profiles SET next_invoice_number = $1 WHERE id = $2 AND user_id = $3", [seq + 1, profile.id, userId]);
    await client.query("COMMIT");
    return seq;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** The number the next invoice in this profile will most likely get (read-only; the real one is reserved on save). */
export async function peekInvoiceSequence(userId: string, profile: BusinessProfileRow, fy: string): Promise<number> {
  const { rows } = await getPool().query<{ next: number }>(
    `SELECT greatest(
       (SELECT coalesce(max(sequence), 0) FROM public.invoices
         WHERE user_id::text = $1 AND financial_year = $2 AND (profile_id = $3 OR ($4 AND profile_id IS NULL))),
       CASE WHEN $4 THEN (SELECT coalesce(max(last_seq), 0) FROM public.invoice_counters WHERE user_id::text = $1 AND financial_year = $2) ELSE 0 END
     )::int + 1 AS next`,
    [userId, fy, profile.id, Boolean(profile.is_default)],
  );
  return rows[0]?.next ?? 1;
}

const WRITABLE = new Set([
  "profile_label", "business_name", "legal_name", "gst_status", "gstin", "pan", "address_line1", "address_line2",
  "city", "state", "state_code", "pincode", "phone", "email", "bank_name", "account_name", "account_number", "ifsc",
  "bank_branch", "upi_id", "logo_url", "signature_url", "signatory_designation", "default_template_id",
  "invoice_prefix", "default_due_days", "default_notes", "default_terms", "round_off_default", "template_accent", "show_logo", "show_seller_email", "show_seller_phone",
]);

/**
 * Update one of the user's profiles (ownership is part of the WHERE clause). When it is the default
 * profile, the same fields are written to the legacy `profiles` row too, so older code paths and
 * anything still reading `profiles` keep seeing identical settings.
 */
export async function writeBusinessProfile(
  userId: string,
  profileId: string,
  cols: Partial<BusinessProfileRow>,
): Promise<BusinessProfileRow | null> {
  const keys = Object.keys(cols).filter((k) => WRITABLE.has(k) && cols[k as keyof BusinessProfileRow] !== undefined);
  const pool = getPool();
  let row: BusinessProfileRow | null;
  if (keys.length === 0) {
    row = (await pool.query<BusinessProfileRow>("SELECT * FROM public.business_profiles WHERE id = $1 AND user_id = $2", [profileId, userId])).rows[0] ?? null;
  } else {
    const params = keys.map((k) => cols[k as keyof BusinessProfileRow]);
    const sets = keys.map((k, i) => `"${k}" = $${i + 1}`).join(", ");
    params.push(profileId, userId);
    row =
      (
        await pool.query<BusinessProfileRow>(
          `UPDATE public.business_profiles SET ${sets} WHERE id = $${keys.length + 1} AND user_id = $${keys.length + 2} RETURNING *`,
          params,
        )
      ).rows[0] ?? null;
  }
  if (row?.is_default && keys.length) {
    const legacy = legacyFromBusiness(Object.fromEntries(keys.map((k) => [k, cols[k as keyof BusinessProfileRow]])));
    const lk = Object.keys(legacy);
    if (lk.length) {
      await pool.query(
        `UPDATE public.profiles SET ${lk.map((k, i) => `"${k}" = $${i + 1}`).join(", ")} WHERE user_id::text = $${lk.length + 1}`,
        [...lk.map((k) => legacy[k as keyof typeof legacy]), userId],
      );
    }
  }
  return row;
}

/** True when another profile (or the legacy settings row) still points at this branding file. */
export async function brandingPathInUse(userId: string, path: string, exceptProfileId: string | null): Promise<boolean> {
  const { rows } = await getPool().query<{ n: number }>(
    `SELECT (
       (SELECT count(*) FROM public.business_profiles WHERE user_id = $1 AND (logo_url = $2 OR signature_url = $2) AND id IS DISTINCT FROM $3::uuid)
     + (SELECT count(*) FROM public.profiles p WHERE p.user_id::text = $1 AND (p.logo_path = $2 OR p.signature_path = $2)
          AND NOT EXISTS (SELECT 1 FROM public.business_profiles b WHERE b.id = $3::uuid AND b.is_default))
     )::int AS n`,
    [userId, path, exceptProfileId],
  );
  return (rows[0]?.n ?? 0) > 0;
}