import { NextResponse } from "next/server";
import { chainedRest, parseIntentRequest, sanitizeActions } from "@/lib/voice/intent";
import { DEFAULT_INTENT_MODEL, describeRequest, modelParams, SYSTEM_PROMPT } from "@/lib/voice/intent-prompt";

export const runtime = "nodejs";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const FALLBACK = { fallback: true } as const;

export async function POST(request: Request) {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return NextResponse.json(FALLBACK);

  // The call spends the app's key, so it needs a signed-in user.
  const { auth } = await import("@/lib/auth/auth");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = parseIntentRequest(await request.json().catch(() => null));
  if (!input) return NextResponse.json({ error: "Missing transcript" }, { status: 400 });

  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_INTENT_MODEL;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        ...modelParams(model),
        temperature: 0,
        max_tokens: 300,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: describeRequest(input) },
        ],
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      console.warn(`[voice/intent] Groq returned ${res.status}`);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("retry-after")) || undefined;
        return NextResponse.json({ error: "Rate limited", source: "groq", retryAfter }, { status: 429 });
      }
      return NextResponse.json({ error: "Intent service unavailable" }, { status: 502 });
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const output: unknown = JSON.parse(data.choices?.[0]?.message?.content ?? "{}");
    return NextResponse.json({ actions: sanitizeActions(output, input), then: chainedRest(output) });
  } catch (err) {
    console.warn("[voice/intent] Groq call failed:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "Intent service unavailable" }, { status: 502 });
  }
}