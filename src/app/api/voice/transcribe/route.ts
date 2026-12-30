import { NextResponse } from "next/server";

export const runtime = "nodejs";

const LISTEN = "https://api.deepgram.com/v1/listen";
const MAX_BYTES = 1_000_000; // about 30 s of 16 kHz mono
const TERMS = ["invoice", "proforma", "credit note", "debit note", "GSTIN", "PAN", "TDS", "rate", "quantity", "unit price", "contact person", "Maharashtra", "Gujarat"];

const key = () => process.env.DEEPGRAM_API_KEY?.trim();

async function signedIn(request: Request) {
  const { auth } = await import("@/lib/auth/auth");
  return !!(await auth.api.getSession({ headers: request.headers }))?.user;
}

/** Lets the browser pick its speech engine before opening the microphone. */
export async function GET(request: Request) {
  if (!key()) return NextResponse.json({ available: false });
  if (!(await signedIn(request))) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ available: true });
}

export async function POST(request: Request) {
  const apiKey = key();
  if (!apiKey) return NextResponse.json({ fallback: true });
  if (!(await signedIn(request))) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return NextResponse.json({ error: "Audio too long" }, { status: 413 });
  const audio = await request.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX_BYTES) return NextResponse.json({ error: "Bad audio" }, { status: 413 });

  const params = new URL(request.url).searchParams;
  const query = new URLSearchParams({ model: "nova-3", language: params.get("lang") === "hi-IN" ? "hi" : "multi", smart_format: "true" });
  for (const term of [...TERMS, ...params.getAll("k").slice(0, 30)]) query.append("keyterm", term.slice(0, 60));
  try {
    const res = await fetch(`${LISTEN}?${query}`, {
      method: "POST",
      headers: { Authorization: `Token ${apiKey}`, "Content-Type": "audio/wav" },
      body: audio,
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      console.warn(`[voice/transcribe] Deepgram returned ${res.status}`);
      return NextResponse.json({ error: "Transcription unavailable" }, { status: 502 });
    }
    const data = (await res.json()) as { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } };
    return NextResponse.json({ transcript: data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "" });
  } catch (err) {
    console.warn("[voice/transcribe] failed:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "Transcription unavailable" }, { status: 502 });
  }
}
