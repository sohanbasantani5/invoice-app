import "server-only";

// Linked logins: separate Better Auth users (each with their own password or Google sign-in) that
// show together in one switcher. Two users are linked when they share a group_key.

import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/pool";
import type { BusinessProfileRow } from "./mapping";

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** Every user sharing a group with userId, always including userId itself. */
export async function linkedUserIds(userId: string, db: Queryable = getPool()): Promise<string[]> {
  try {
    const { rows } = await db.query(
      `SELECT DISTINCT g2.user_id FROM public.linked_account_groups g1
       JOIN public.linked_account_groups g2 ON g2.group_key = g1.group_key
       WHERE g1.user_id = $1`,
      [userId],
    );
    return [...new Set([userId, ...rows.map((r) => String(r.user_id))])];
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "42P01") return [userId]; // migration 006 not applied
    throw err;
  }
}

export async function areLinked(a: string, b: string, db: Queryable = getPool()): Promise<boolean> {
  if (a === b) return true;
  return (await linkedUserIds(a, db)).includes(b);
}

/**
 * Put a and b in the same group. Reuses an existing key of either side and copies every member of
 * the other side's groups into it, so membership stays one flat set. Only inserts rows.
 */
export async function linkUsers(a: string, b: string, db: Queryable = getPool()): Promise<string> {
  const { rows } = await db.query(
    `SELECT group_key FROM public.linked_account_groups WHERE user_id = ANY($1::text[]) ORDER BY created_at ASC LIMIT 1`,
    [[a, b]],
  );
  const key = rows[0] ? String(rows[0].group_key) : randomUUID();
  const members = new Set<string>([a, b, ...(await linkedUserIds(a, db)), ...(await linkedUserIds(b, db))]);
  for (const m of members) {
    await db.query(`INSERT INTO public.linked_account_groups (group_key, user_id) VALUES ($1, $2) ON CONFLICT (group_key, user_id) DO NOTHING`, [key, m]);
  }
  return key;
}

export type SwitcherProfile = BusinessProfileRow & { owner_email: string | null };

/** All business profiles across the current user and every linked login, with each login's email. */
export async function getSwitcherAccountsAndProfiles(userId: string): Promise<SwitcherProfile[]> {
  const ids = await linkedUserIds(userId);
  const { rows } = await getPool().query<SwitcherProfile>(
    `SELECT b.*, u.email AS owner_email
     FROM public.business_profiles b
     LEFT JOIN public."user" u ON u.id = b.user_id
     WHERE b.user_id = ANY($1::text[])
     ORDER BY (b.user_id = $2) DESC, u.email ASC, b.is_default DESC NULLS LAST, b.created_at ASC`,
    [ids, userId],
  );
  return rows;
}

/** Remove `targetUserId` from every link group it shares with `userId`. Logins and their data stay. */
export async function unlinkUser(userId: string, targetUserId: string, db: Queryable = getPool()): Promise<number> {
  if (userId === targetUserId) return 0;
  const { rows } = await db.query(
    `DELETE FROM public.linked_account_groups
     WHERE user_id = $2 AND group_key IN (SELECT group_key FROM public.linked_account_groups WHERE user_id = $1)
     RETURNING id`,
    [userId, targetUserId],
  );
  return rows.length;
}
