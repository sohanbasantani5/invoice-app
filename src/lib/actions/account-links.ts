"use server";

// Google "link mode": remember (server-side, for 10 minutes) which login asked to link, so the
// Google account that signs in next is linked to it at /api/account-links/complete.

import { randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/server";
import { getPool } from "@/lib/db/pool";

const LINK_INTENT_COOKIE = "link_intent";

export async function startGoogleLink(): Promise<{ ok: true } | { ok: false; error: string }> {
  const { user } = await getSession();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };
  const token = randomBytes(24).toString("base64url");
  await getPool().query(
    `INSERT INTO public."verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, now() + interval '10 minutes', now(), now())`,
    [randomUUID(), `link-intent:${token}`, user.id],
  );
  (await cookies()).set(LINK_INTENT_COOKIE, token, {
    path: "/",
    maxAge: 600,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return { ok: true };
}
