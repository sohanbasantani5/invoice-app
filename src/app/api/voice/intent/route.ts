import { NextResponse } from "next/server";
import { chainedRest, parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { describeRequest } from "@/lib/voice/intent-prompt";
import { configuredAttempts, runChain } from "@/lib/voice/providers";

export const runtime = "nodejs";
// Longer than the provider chain (TOTAL_MS).
export const maxDuration = 30;

const FALLBACK = { fallback: true } as const;

export async function POST(request: Request) {
  const attempts = configuredAttempts();
  if (!attempts.length) return NextResponse.json(FALLBACK);

  // The call spends the app's keys, so it needs a signed-in user.
  const { auth } = await import("@/lib/auth/auth");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = parseIntentRequest(await request.json().catch(() => null));
  if (!input) return NextResponse.json({ error: "Missing transcript" }, { status: 400 });

  const result = await runChain(attempts, describeRequest(input));
  if (result.ok) {
    return NextResponse.json({ actions: sanitizeActions(result.output, input), then: chainedRest(result.output), provider: result.provider });
  }

  const tried = [...new Set(result.failures.map((f) => f.provider))];
  const limited = result.failures.filter((f) => f.status === 429);
  if (limited.length && limited.length === result.failures.length) {
    // The soonest wait is the one that matters.
    const waits = limited.filter((f) => f.retryAfter).sort((a, b) => a.retryAfter! - b.retryAfter!);
    const first = waits[0] ?? limited[0];
    return NextResponse.json({ error: "Rate limited", source: first.provider, retryAfter: first.retryAfter, tried }, { status: 429 });
  }
  return NextResponse.json({ error: "Intent service unavailable", tried }, { status: 502 });
}
