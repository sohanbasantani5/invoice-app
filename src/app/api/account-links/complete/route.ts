import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth/auth";
import { getPool } from "@/lib/db/pool";
import { linkUsers } from "@/lib/profile/linked-accounts";

const LINK_INTENT_COOKIE = "link_intent";

/** Google returns here in link mode: link the Google login that just signed in to the one that asked. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const token = request.cookies.get(LINK_INTENT_COOKIE)?.value ?? "";
  const done = (path: string) => {
    const res = NextResponse.redirect(new URL(path, origin));
    res.cookies.set(LINK_INTENT_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return done("/dashboard");

  const pool = getPool();
  const { rows } = await pool.query<{ value: string }>(
    `DELETE FROM public."verification" WHERE identifier = $1 AND "expiresAt" > now() RETURNING value`,
    [`link-intent:${token}`],
  );
  const requester = rows[0]?.value;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!requester || !session?.user) return done("/login?error=" + encodeURIComponent("The link request expired. Try again."));
  if (session.user.id !== requester) await linkUsers(requester, session.user.id);
  return done("/dashboard?linked=1");
}
