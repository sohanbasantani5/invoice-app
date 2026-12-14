// Password hashing for Better Auth. New passwords use Better Auth's own scrypt hash; existing
// bcrypt hashes (migrated users, and every password set before this change) still verify.

import bcrypt from "bcryptjs";
import { hashPassword as scryptHash, verifyPassword as scryptVerify } from "better-auth/crypto";

export const isBcryptHash = (hash: string) => /^\$2[abxy]\$\d{2}\$/.test(hash);

export function hashPassword(password: string): Promise<string> {
  return scryptHash(password);
}

/** Never throws: a missing or malformed stored hash is simply "wrong password". */
export async function verifyPassword({ hash, password }: { hash: string; password: string }): Promise<boolean> {
  if (!hash || typeof hash !== "string") return false;
  try {
    if (isBcryptHash(hash)) return await bcrypt.compare(password, hash);
    return await scryptVerify({ hash, password });
  } catch {
    return false;
  }
}
