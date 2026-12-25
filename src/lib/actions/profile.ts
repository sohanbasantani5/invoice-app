"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { profileSections, clearGstinWhenUnregistered, type ProfileSection } from "@/lib/validation/profile";
import { checkGstin } from "@/lib/validation/india";
import type { ProfileRow } from "@/types/database";
import { DEFAULT_BODY, DEFAULT_BODY_FALLBACK, DEFAULT_SUBJECT } from "@/lib/invoice/email";
import { validateSafeImage, SAFE_IMAGE_MAX_BYTES } from "@/lib/invoice/upload-security";
import { brandingPathInUse, writeBusinessProfile } from "@/lib/profile/active-profile";
import { splitProfileValues } from "@/lib/profile/mapping";

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const sectionName = z.enum(["business", "address", "payments", "defaults", "branding", "email"]);

/** Save one section of the business profile. Used by onboarding steps and Settings tabs. */
export async function saveProfileSection(
  section: ProfileSection,
  input: unknown,
  opts: { completeOnboarding?: boolean } = {},
): Promise<ActionResult> {
  const { supabase, user, legacyProfile: profile, activeProfile } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };

  const name = sectionName.safeParse(section);
  if (!name.success) return { ok: false, error: "Unknown section." };
  const parsed = profileSections[name.data].safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, error: "Please check the highlighted fields.", fieldErrors };
  }

  const values: Partial<ProfileRow> = clearGstinWhenUnregistered({ ...parsed.data } as Partial<ProfileRow>);

  // GSTIN → fill state and PAN if they're empty (04 §6).
  if (name.data === "address" && values.gstin) {
    const g = checkGstin(values.gstin);
    if (g.ok) {
      values.state_code ??= g.stateCode;
      values.pan ??= g.pan;
    }
  }
  // Saving the default wording stores "nothing", so future improvements to the default reach you.
  if (name.data === "email") {
    const same = (a: string | null | undefined, b: string) => (a ?? "").replace(/\r\n?/g, "\n").trim() === b.trim();
    if (same(values.email_subject_template, DEFAULT_SUBJECT)) values.email_subject_template = null;
    if (same(values.email_body_template, DEFAULT_BODY)) values.email_body_template = null;
    if (same(values.email_body_fallback_template, DEFAULT_BODY_FALLBACK)) values.email_body_fallback_template = null;
  }
  if (opts.completeOnboarding) values.onboarding_completed = true;
  if (!profile && !values.email && user.email) values.email = user.email;

  // With business profiles: business fields go to the active profile; user-level fields (email
  // wording, onboarding) stay on `profiles`. The default profile is mirrored to `profiles` as well,
  // so the legacy row always matches it. Without an active profile (first onboarding step, or the
  // migration not applied) everything is written to `profiles` exactly as before.
  if (activeProfile) {
    const { business, user: userLevel } = splitProfileValues(values);
    try {
      await writeBusinessProfile(user.id, activeProfile.id, business);
    } catch (err: unknown) {
      return { ok: false, error: "Couldn't save. " + ((err as Error)?.message ?? "") };
    }
    const legacyValues = activeProfile.is_default ? values : userLevel;
    if (Object.keys(legacyValues).length || !profile) {
      const { error } = await supabase
        .from("profiles")
        .upsert({ ...legacyValues, user_id: user.id }, { onConflict: "user_id" });
      if (error) return { ok: false, error: "Couldn't save. " + error.message };
    }
  } else {
    const { error } = await supabase
      .from("profiles")
      .upsert({ ...values, user_id: user.id }, { onConflict: "user_id" });
    if (error) return { ok: false, error: "Couldn't save. " + error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export type BrandingUploadKind = "logo" | "signature";
export type BrandingUploadResult = { ok: true; path: string; url: string | null } | { ok: false; error: string };

/** Authoritative server-side PNG/JPEG upload; the browser never chooses the storage path. */
export async function uploadBrandingImage(kind: BrandingUploadKind, file: File, previousPath: string | null): Promise<BrandingUploadResult> {
  if (kind !== "logo" && kind !== "signature") return { ok: false, error: "Invalid image type." };
  if (!(file instanceof File) || file.size > SAFE_IMAGE_MAX_BYTES) return { ok: false, error: "Image must be 2 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = validateSafeImage(file, bytes);
  if (!checked.ok) return checked;
  const { supabase, user, activeProfile } = await getSession();
  if (!user) return { ok: false, error: "Please sign in again." };
  const extMap: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
  };
  const ext = extMap[checked.type] ?? "png";
  const path = `${user.id}/${kind}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("branding").upload(path, bytes, { upsert: true, contentType: checked.type });
  if (error) return { ok: false, error: error.message || "Upload failed." };
  const saved = await saveProfileSection("branding", { [`${kind}_path`]: path });
  if (!saved.ok) {
    await supabase.storage.from("branding").remove([path]);
    return saved;
  }
  // Another profile may still use the old file (e.g. the same logo on two businesses): keep it then.
  if (previousPath && previousPath !== path) {
    const shared = activeProfile ? await brandingPathInUse(user.id, previousPath, activeProfile.id).catch(() => true) : false;
    if (!shared) await supabase.storage.from("branding").remove([previousPath]);
  }
  const signed = await supabase.storage.from("branding").createSignedUrl(path, 3600);
  return { ok: true, path, url: signed.data?.signedUrl ?? null };
}
