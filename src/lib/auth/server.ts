import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "./auth";
import { getPool } from "@/lib/db/pool";
import { createDbClient, type DbClient } from "@/lib/db/client";
import type { ProfileRow } from "@/types/database";
import { getActiveProfile, scopeFor } from "@/lib/profile/active-profile";
import { overlayProfile, type BusinessProfileRow } from "@/lib/profile/mapping";

export type SessionResult = {
  session: typeof auth.$Infer.Session.session | null;
  user: typeof auth.$Infer.Session.user | null;
  /** Settings as the app reads them: the legacy row with every business field from the active profile. */
  profile: ProfileRow | null;
  profileError: string | null;
  /** The business profile everything is scoped to (null before onboarding or without the migration). */
  activeProfile: BusinessProfileRow | null;
  allProfiles: BusinessProfileRow[];
  /** The raw `profiles` row (user-level settings). */
  legacyProfile: ProfileRow | null;
  db: DbClient;
  supabase: DbClient;
};

export const getSession = cache(async (): Promise<SessionResult> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    const db = createDbClient();
    return { session: null, user: null, profile: null, profileError: null, activeProfile: null, allProfiles: [], legacyProfile: null, db, supabase: db };
  }
  const user = session.user;
  const { profile: legacyProfile, profileError } = await getProfileForUser(user.id);
  let activeProfile: BusinessProfileRow | null = null;
  let allProfiles: BusinessProfileRow[] = [];
  let resolveError: string | null = null;
  if (!profileError) {
    try {
      ({ activeProfile, allProfiles } = await getActiveProfile(user.id, legacyProfile));
    } catch (err: unknown) {
      resolveError = (err as Error)?.message ?? "Failed to load business profiles";
    }
  }
  const profile = legacyProfile && activeProfile ? overlayProfile(legacyProfile, activeProfile) : legacyProfile;
  const db = createDbClient(user.id, scopeFor(activeProfile));
  return {
    session: session.session,
    user,
    profile,
    profileError: profileError ?? resolveError,
    activeProfile,
    allProfiles,
    legacyProfile,
    db,
    supabase: db,
  };
});

export const getUser = cache(async () => {
  const { user, db, supabase } = await getSession();
  return { user, db, supabase };
});

export async function getProfileForUser(
  userId: string
): Promise<{ profile: ProfileRow | null; profileError: string | null }> {
  try {
    const pool = getPool();
    const res = await pool.query("SELECT * FROM profiles WHERE user_id = $1", [userId]);
    return { profile: res.rows[0] ?? null, profileError: null };
  } catch (err: any) {
    return { profile: null, profileError: err?.message ?? "Failed to fetch profile" };
  }
}

/** Settings for the active business profile (same value as getSession().profile). */
export const getProfile = cache(async () => {
  const { user, profile, profileError } = await getSession();
  if (!user) return { profile: null, profileError: null };
  return { profile, profileError };
});

export async function requireAuth() {
  const { user } = await getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}
