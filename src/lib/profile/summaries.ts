import "server-only";

import { isAvatarRef } from "./avatar-ref";
import { summarize, type BusinessProfileRow, type ProfileSummary } from "./mapping";

type Storage = { storage: { from: (b: string) => { createSignedUrl: (p: string, s: number) => Promise<{ data: { signedUrl: string } | null }> } } };

/** Profiles for the switcher, with a short-lived logo URL for each profile that shows one. */
export async function profileSummaries(db: Storage, profiles: (BusinessProfileRow & { owner_email?: string | null })[]): Promise<ProfileSummary[]> {
  return Promise.all(
    profiles.map(async (p) => {
      let logo: string | null = null;
      if (isAvatarRef(p.logo_url)) return summarize(p, p.logo_url); // preset avatar: nothing to sign
      if (p.logo_url && p.show_logo !== false) {
        try {
          const url = (await db.storage.from("branding").createSignedUrl(p.logo_url, 3600)).data?.signedUrl ?? null;
          logo = url && (url.startsWith("/") || url.startsWith("https://")) && url !== p.logo_url ? url : null;
        } catch {
          logo = null; // monogram instead
        }
      }
      return summarize(p, logo);
    }),
  );
}
