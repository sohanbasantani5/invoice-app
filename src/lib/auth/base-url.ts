// Canonical origin for Better Auth. Google's redirect_uri is `${baseURL}/api/auth/callback/google`,
// so this must never be a per-deployment preview URL (that causes redirect_uri_mismatch on every deploy).

export const PRODUCTION_ORIGIN = "https://invoice-app-sohan.vercel.app";
export const LOCAL_ORIGIN = "http://localhost:3000";

/** Strip quotes and an inline `# comment` (as some .env files carry) and keep only a valid http(s) origin. */
export function cleanOrigin(raw: string | undefined | null): string | null {
  const cleaned = String(raw ?? "")
    .split("#")[0]
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!cleaned) return null;
  try {
    const withProto = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    const u = new URL(withProto);
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * BETTER_AUTH_URL, else the project's production domain on Vercel (VERCEL_PROJECT_PRODUCTION_URL is
 * the same on every deployment, previews included), else localhost for development.
 */
export function resolveAuthBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return cleanOrigin(env.BETTER_AUTH_URL) ?? cleanOrigin(env.VERCEL_PROJECT_PRODUCTION_URL) ?? LOCAL_ORIGIN;
}

export function resolveTrustedOrigins(baseUrl: string, env: Record<string, string | undefined> = process.env): string[] {
  const list = [baseUrl, PRODUCTION_ORIGIN, LOCAL_ORIGIN, cleanOrigin(env.VERCEL_PROJECT_PRODUCTION_URL)];
  return [...new Set(list.filter((x): x is string => Boolean(x)))];
}
