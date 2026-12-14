"use server";

// Server actions for business profiles. Every action re-reads the signed-in user and checks the
// profile belongs to them; the browser never decides whose data it touches.

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { getPool } from "@/lib/db/pool";
import { checkGstin, normalizeCode } from "@/lib/validation/india";
import { stateName } from "@/lib/india/states";
import { listProfiles, writeBusinessProfile } from "@/lib/profile/active-profile";
import { getSwitcherAccountsAndProfiles, unlinkUser } from "@/lib/profile/linked-accounts";
import { ACTIVE_PROFILE_COOKIE, derivePrefix, legacyFromBusiness, type BusinessProfileRow } from "@/lib/profile/mapping";

export type ProfileActionResult = { ok: true; id: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

const uuid = z.uuid();
const templateId = z.string().trim().regex(/^[a-z0-9_-]{1,40}$/).default("default");
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const createSchema = z.object({
  profile_label: z.string().trim().min(1, "Give the profile a short label.").max(60),
  business_name: z.string().trim().min(1, "Enter the business or legal name.").max(120),
  gstin: optional(15),
  state_code: z
    .string()
    .trim()
    .regex(/^(\d{2})?$/, "Pick a state.")
    .optional()
    .transform((v) => (v ? v : null)),
  default_template_id: templateId,
});
export type CreateProfileInput = z.input<typeof createSchema>;

const updateSchema = z.object({
  profile_label: z.string().trim().min(1, "Give the profile a short label.").max(60).optional(),
  business_name: z.string().trim().min(1, "Enter the business or legal name.").max(120).optional(),
  default_template_id: templateId.optional(),
  invoice_prefix: z
    .string()
    .trim()
    .max(8, "Keep the prefix to 8 characters so numbers stay under 16.")
    .regex(/^[A-Za-z0-9-]*$/, "Use letters, digits or -.")
    .transform((v) => v.toUpperCase() || "INV")
    .optional(),
});
export type UpdateProfileInput = z.input<typeof updateSchema>;

function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of error.issues) out[String(i.path[0])] ??= i.message;
  return out;
}

async function setActiveCookie(profileId: string) {
  (await cookies()).set(ACTIVE_PROFILE_COOKIE, profileId, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
}

/** Switch the workspace. Only one of the user's own profiles can be chosen. */
export async function switchBusinessProfile(profileId: string): Promise<ProfileActionResult> {
  const { user, allProfiles } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  if (!uuid.safeParse(profileId).success || !allProfiles.some((p) => p.id === profileId))
    return { ok: false, error: "That profile isn't on your account." };
  await setActiveCookie(profileId);
  revalidatePath("/", "layout");
  return { ok: true, id: profileId };
}

/** Add a profile (no limit) and switch into it. */
export async function createBusinessProfile(input: CreateProfileInput): Promise<ProfileActionResult> {
  const { user, allProfiles, legacyProfile } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;

  let gstin: string | null = null;
  let pan: string | null = null;
  let stateCode = v.state_code;
  if (v.gstin) {
    gstin = normalizeCode(v.gstin);
    const g = checkGstin(gstin);
    if (!g.ok) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: { gstin: "This doesn't look like a valid GSTIN (15 characters)." } };
    stateCode ??= g.stateCode;
    pan = g.pan;
  }

  const existing = allProfiles.length ? allProfiles : await listProfiles(user.id).catch(() => [] as BusinessProfileRow[]);
  const prefix = derivePrefix(v.profile_label, existing.map((p) => p.invoice_prefix || "INV"));
  try {
    const { rows } = await getPool().query<{ id: string }>(
      `INSERT INTO public.business_profiles
         (user_id, profile_label, business_name, legal_name, gst_status, gstin, pan, state_code, state,
          default_template_id, invoice_prefix, email, is_default)
       VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        user.id,
        v.profile_label,
        v.business_name,
        gstin ? "regular" : "unregistered",
        gstin,
        pan,
        stateCode,
        stateCode ? stateName(stateCode) || null : null,
        v.default_template_id,
        prefix,
        legacyProfile?.email ?? user.email ?? null,
        existing.length === 0,
      ],
    );
    const id = rows[0].id;
    await setActiveCookie(id);
    revalidatePath("/", "layout");
    return { ok: true, id };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "42P01") return { ok: false, error: "Profiles aren't set up on the database yet." };
    return { ok: false, error: "Couldn't create the profile. " + ((err as Error)?.message ?? "") };
  }
}

/**
 * Delete one of the user's profiles. Its invoices, clients and items move to the remaining default
 * profile first, so nothing is lost; if it was the default, the oldest remaining profile becomes the
 * default (and the legacy settings row is synced to it). The user always keeps at least one profile.
 */
export async function deleteBusinessProfile(profileId: string): Promise<ProfileActionResult> {
  const { user, allProfiles } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  const doomed = uuid.safeParse(profileId).success ? allProfiles.find((p) => p.id === profileId) : undefined;
  if (!doomed) return { ok: false, error: "That profile isn't on your account." };
  if (allProfiles.length <= 1) return { ok: false, error: "You must keep at least one profile." };

  const rest = allProfiles.filter((p) => p.id !== profileId);
  const fallback = rest.find((p) => p.is_default) ?? [...rest].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    if (doomed.is_default) {
      // One default per user (unique index): clear the old one before promoting the fallback.
      await client.query("UPDATE public.business_profiles SET is_default = false WHERE id = $1 AND user_id = $2", [doomed.id, user.id]);
      await client.query("UPDATE public.business_profiles SET is_default = true WHERE id = $1 AND user_id = $2", [fallback.id, user.id]);
    }
    for (const table of ["invoices", "clients", "items"]) {
      await client.query(`UPDATE public.${table} SET profile_id = $1 WHERE profile_id = $2 AND user_id::text = $3`, [fallback.id, doomed.id, user.id]);
    }
    const del = await client.query("DELETE FROM public.business_profiles WHERE id = $1 AND user_id = $2", [doomed.id, user.id]);
    if (del.rowCount !== 1) throw new Error("Profile not found.");
    if (doomed.is_default) {
      const legacy = legacyFromBusiness(fallback);
      const keys = Object.keys(legacy);
      if (keys.length) {
        await client.query(
          `UPDATE public.profiles SET ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(", ")} WHERE user_id::text = $${keys.length + 1}`,
          [...keys.map((k) => legacy[k as keyof typeof legacy]), user.id],
        );
      }
    }
    await client.query("COMMIT");
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => {});
    return { ok: false, error: "Couldn't delete the profile. " + ((err as Error)?.message ?? "") };
  } finally {
    client.release();
  }

  await setActiveCookie(fallback.id);
  revalidatePath("/", "layout");
  return { ok: true, id: fallback.id };
}

/** Rename a profile or change its default template / invoice prefix (any of the user's profiles). */
export async function updateBusinessProfile(profileId: string, input: UpdateProfileInput): Promise<ProfileActionResult> {
  const { user, allProfiles } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  if (!uuid.safeParse(profileId).success || !allProfiles.some((p) => p.id === profileId))
    return { ok: false, error: "That profile isn't on your account." };
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const cols: Partial<BusinessProfileRow> = { ...v };
  if (v.invoice_prefix) {
    const clash = allProfiles.find((p) => p.id !== profileId && (p.invoice_prefix || "INV").toUpperCase() === v.invoice_prefix);
    if (clash)
      return {
        ok: false,
        error: "Please check the highlighted fields.",
        fieldErrors: { invoice_prefix: `“${clash.profile_label}” already uses ${v.invoice_prefix}. Pick another so numbers never clash.` },
      };
  }
  const row = await writeBusinessProfile(user.id, profileId, cols);
  if (!row) return { ok: false, error: "That profile isn't on your account." };
  revalidatePath("/", "layout");
  return { ok: true, id: row.id };
}

export type RemoveProfileResult =
  | { ok: true; mode: "deleted" | "unlinked"; id: string }
  | { ok: false; error: string };

/**
 * Delete button in Settings → Profiles, for any row in the linked list.
 *  A. A profile on the signed-in login, when that login has another profile: deleted, its invoices,
 *     clients and items moved to the remaining profile (deleteBusinessProfile).
 *  B. A profile on another linked login: that login is unlinked from this one. Its sign-in, profiles,
 *     invoices and clients are untouched; it just leaves the switcher.
 * (Removing the signed-in login's only profile is done from the browser: switch to another linked
 *  login first, then that login unlinks this one through case B.)
 */
export async function removeOrDeleteLinkedProfile(profileId: string): Promise<RemoveProfileResult> {
  const { user, allProfiles } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  if (!uuid.safeParse(profileId).success) return { ok: false, error: "That profile isn't on your account." };
  const linked = await getSwitcherAccountsAndProfiles(user.id);
  const target = linked.find((p) => p.id === profileId);
  if (!target) return { ok: false, error: "That profile isn't on your account." };
  if (linked.length <= 1) return { ok: false, error: "You must keep at least one profile." };

  if (target.user_id === user.id) {
    if (allProfiles.length <= 1) return { ok: false, error: "Switch to another linked account first, then remove this one." };
    const r = await deleteBusinessProfile(profileId);
    return r.ok ? { ok: true, mode: "deleted", id: r.id } : r;
  }

  const removed = await unlinkUser(user.id, target.user_id);
  if (removed === 0) return { ok: false, error: "That account isn't linked to yours." };
  revalidatePath("/", "layout");
  return { ok: true, mode: "unlinked", id: profileId };
}
