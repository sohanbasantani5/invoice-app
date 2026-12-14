// Keeps exactly one clean email/password ("credential") account per user.

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

/**
 * After a password reset: keep the most recently updated credential row (the one holding the new
 * hash), make its accountId the user id, and delete any other credential rows for that user.
 * Google / other provider accounts are never touched. Returns whether a usable row remains.
 */
export async function normalizeCredentialAccount(db: Queryable, userId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT id FROM public."account"
     WHERE "userId" = $1 AND "providerId" = 'credential' AND coalesce("password", '') <> ''
     ORDER BY "updatedAt" DESC NULLS LAST, "createdAt" DESC NULLS LAST
     LIMIT 1`,
    [userId],
  );
  const keep = rows[0]?.id as string | undefined;
  if (!keep) return false;
  await db.query(`DELETE FROM public."account" WHERE "userId" = $1 AND "providerId" = 'credential' AND id <> $2`, [userId, keep]);
  await db.query(`UPDATE public."account" SET "accountId" = $1, "updatedAt" = now() WHERE id = $2 AND "accountId" IS DISTINCT FROM $1`, [userId, keep]);
  return true;
}
