import { NextResponse } from "next/server";
import { configuredAttempts, runChain } from "@/lib/voice/providers";
import { describeTextPlanRequest, parseTextPlanRequest, sanitizeTextPlan, TEXT_PLAN_SYSTEM_PROMPT } from "@/lib/voice/text-plan";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const attempts = configuredAttempts(process.env, TEXT_PLAN_SYSTEM_PROMPT);
  if (!attempts.length) return NextResponse.json({ error: "No AI provider configured" }, { status: 503 });

  // The call spends the app's keys, so it needs a signed-in user.
  const { auth } = await import("@/lib/auth/auth");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = parseTextPlanRequest(await request.json().catch(() => null));
  if (!input) return NextResponse.json({ error: "Missing prompt" }, { status: 400 });

  const result = await runChain(attempts, describeTextPlanRequest(input));
  if (result.ok) {
    return NextResponse.json({ plan: sanitizeTextPlan(result.output), provider: result.provider });
  }

  const tried = [...new Set(result.failures.map((f) => f.provider))];
  const limited = result.failures.filter((f) => f.status === 429);
  if (limited.length && limited.length === result.failures.length) {
    const waits = limited.filter((f) => f.retryAfter).sort((a, b) => a.retryAfter! - b.retryAfter!);
    const first = waits[0] ?? limited[0];
    return NextResponse.json({ error: "Rate limited", source: first.provider, retryAfter: first.retryAfter, tried }, { status: 429 });
  }
  return NextResponse.json({ error: "Text planner unavailable", tried }, { status: 502 });
}
