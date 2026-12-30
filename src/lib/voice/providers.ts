/** The intent brain's providers, tried in order until one answers. Keys stay on the server. */
import { modelParams, SYSTEM_PROMPT } from "./intent-prompt";

export type ProviderId = "cerebras" | "groq" | "gemini";
export type Failure = { provider: ProviderId; model: string; status: number; retryAfter?: number };
export type BrainResult = { ok: true; provider: ProviderId; model: string; output: unknown } | { ok: false; failures: Failure[] };

type Attempt = { provider: ProviderId; model: string; call: (user: string, signal: AbortSignal) => Promise<Response>; read: (data: unknown) => string | undefined };

const PER_TRY_MS = 3000;
const TOTAL_MS = 8000;

type Env = Record<string, string | undefined>;
const clean = (v: string | undefined) => v?.trim() || undefined;

function openAiAttempt(provider: ProviderId, url: string, key: string, model: string, params: Record<string, unknown>): Attempt {
  return {
    provider,
    model,
    call: (user, signal) =>
      fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          ...params,
          temperature: 0,
          max_tokens: 300,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: user },
          ],
        }),
        signal,
      }),
    read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content,
  };
}

function geminiAttempt(key: string, model: string): Attempt {
  return {
    provider: "gemini",
    model,
    call: (user, signal) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          // Thinking models spend output tokens before answering, so leave room.
          generationConfig: { temperature: 0, maxOutputTokens: 1024, responseMimeType: "application/json" },
        }),
        signal,
      }),
    read: (d) => (d as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join(""),
  };
}

export function configuredAttempts(env: Env = process.env): Attempt[] {
  const list: Attempt[] = [];
  const cerebras = clean(env.CEREBRAS_API_KEY);
  if (cerebras) {
    const url = "https://api.cerebras.ai/v1/chat/completions";
    for (const model of [clean(env.CEREBRAS_MODEL) ?? "qwen-3.8-27b", "gpt-oss-120b"]) {
      if (list.some((a) => a.model === model)) continue;
      list.push(openAiAttempt("cerebras", url, cerebras, model, { reasoning_effort: model.startsWith("qwen") ? "none" : "low" }));
    }
  }
  const groq = clean(env.GROQ_API_KEY);
  if (groq) {
    const models = [clean(env.GROQ_MODEL) ?? "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];
    for (const model of new Set(models)) list.push(openAiAttempt("groq", "https://api.groq.com/openai/v1/chat/completions", groq, model, modelParams(model)));
  }
  const gemini = clean(env.GEMINI_API_KEY);
  if (gemini) list.push(geminiAttempt(gemini, clean(env.GEMINI_MODEL) ?? "gemini-3.5-flash-lite"));
  return list;
}

/** Any failure (limit, timeout, outage, bad key, unreadable reply) moves on to the next provider. */
export async function runChain(attempts: Attempt[], user: string): Promise<BrainResult> {
  const failures: Failure[] = [];
  const deadline = Date.now() + TOTAL_MS;
  for (const a of attempts) {
    const left = deadline - Date.now();
    if (left < 500) break;
    const fail = (status: number, retryAfter?: number) => {
      console.warn(`[voice/intent] ${a.provider} ${a.model} failed (${status || "no response"})`);
      failures.push({ provider: a.provider, model: a.model, status, retryAfter });
    };
    try {
      const res = await a.call(user, AbortSignal.timeout(Math.min(PER_TRY_MS, left)));
      if (!res.ok) {
        fail(res.status, Number(res.headers.get("retry-after")) || undefined);
        continue;
      }
      const output: unknown = JSON.parse(a.read(await res.json()) ?? "");
      return { ok: true, provider: a.provider, model: a.model, output };
    } catch {
      fail(0);
    }
  }
  return { ok: false, failures };
}
