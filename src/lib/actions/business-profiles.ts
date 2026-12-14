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
import { ACTIVE_PROFILE_COOKIE, derivePrefix, type BusinessProfileRow } from "@/lib/profile/mapping";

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
