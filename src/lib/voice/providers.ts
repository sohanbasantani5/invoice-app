/** The intent brain's providers, tried in order until one answers. Keys stay on the server. */
import { modelParams, SYSTEM_PROMPT } from "./intent-prompt";

export type ProviderId = "gemini" | "cloudflare" | "nvidia" | "cerebras" | "groq" | "openrouter";
export type Failure = { provider: ProviderId; model: string; status: number; retryAfter?: number };
export type BrainResult = { ok: true; provider: ProviderId; model: string; output: unknown } | { ok: false; failures: Failure[] };

type Attempt = { provider: ProviderId; model: string; call: (user: string, signal: AbortSignal) => Promise<Response>; read: (data: unknown) => string | undefined };

/** Slower hosts get longer, so they aren't cut off just before answering. */
const TIMEOUT_MS: Record<ProviderId, number> = { groq: 2500, nvidia: 3500, cloudflare: 3500, gemini: 6000, openrouter: 9000, cerebras: 3000 };
/** Room for one hang at several hosts and still reaching the last one. */
export const TOTAL_MS = 24000;

type Env = Record<string, string | undefined>;
const clean = (v: string | undefined) => v?.trim() || undefined;

/** The JSON object in a reply that may carry reasoning or code fences around it. */
export function jsonText(reply: string | undefined): string {
  const text = (reply ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
  return text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
}

/** `params` override the defaults; `response_format: undefined` drops it for hosts that may reject it. */
function openAiAttempt(provider: ProviderId, url: string, key: string, model: string, params: Record<string, unknown>, systemPrompt: string): Attempt {
  return {
    provider,
    model,
    call: (user, signal) =>
      fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 300,
          response_format: { type: "json_object" },
          ...params,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: user },
          ],
        }),
        signal,
      }),
    read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content,
  };
}

function geminiAttempt(key: string, model: string, systemPrompt: string): Attempt {
  return {
    provider: "gemini",
    model,
    call: (user, signal) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          // Thinking models spend output tokens before answering, so leave room.
          generationConfig: { temperature: 0, maxOutputTokens: 1024, responseMimeType: "application/json" },
        }),
        signal,
      }),
    read: (d) => (d as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join(""),
  };
}

const PLAIN = { max_tokens: 350, response_format: undefined };

/** Every provider with a key, in the order they are tried. */
export function configuredAttempts(env: Env = process.env, systemPrompt: string = SYSTEM_PROMPT): Attempt[] {
  const list: Attempt[] = [];
  /** One attempt per distinct model. */
  const add = (provider: ProviderId, url: string, key: string, models: string[], params: (model: string) => Record<string, unknown>) => {
    for (const model of new Set(models)) list.push(openAiAttempt(provider, url, key, model, params(model), systemPrompt));
  };

  const groq = clean(env.GROQ_API_KEY);
  if (groq) add("groq", "https://api.groq.com/openai/v1/chat/completions", groq, [clean(env.GROQ_MODEL) ?? "qwen/qwen3.8-27b", "openai/gpt-oss-20b"], modelParams);

  const nvidia = clean(env.NVIDIA_API_KEY);
  if (nvidia) {
    add("nvidia", "https://integrate.api.nvidia.com/v1/chat/completions", nvidia, [clean(env.NVIDIA_MODEL) ?? "nvidia/nemotron-3-ultra-550b-a55b"], () => ({
      ...PLAIN,
      chat_template_kwargs: { enable_thinking: false },
    }));
  }

  const account = clean(env.CLOUDFLARE_ACCOUNT_ID);
  const token = clean(env.CLOUDFLARE_API_TOKEN);
  if (account && token) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`;
    add("cloudflare", url, token, [clean(env.CLOUDFLARE_AI_MODEL) ?? "@cf/qwen/qwen3.8-27b"], (m) =>
      m.includes("qwen") ? { ...PLAIN, chat_template_kwargs: { enable_thinking: false } } : PLAIN,
    );
  }

  const gemini = clean(env.GEMINI_API_KEY);
  if (gemini) list.push(geminiAttempt(gemini, clean(env.GEMINI_MODEL) ?? "gemini-3.5-flash-lite", systemPrompt));

  // Only used when a key is added; not part of the measured order.
  const cerebras = clean(env.CEREBRAS_API_KEY);
  if (cerebras) {
    add("cerebras", "https://api.cerebras.ai/v1/chat/completions", cerebras, [clean(env.CEREBRAS_MODEL) ?? "qwen-3.8-27b", "gpt-oss-120b"], (m) => ({
      reasoning_effort: m.startsWith("qwen") ? "none" : "low",
    }));
  }

  // The free router picks a different model each time, some of which reason before answering.
  const openrouter = clean(env.OPENROUTER_API_KEY);
  if (openrouter) add("openrouter", "https://openrouter.ai/api/v1/chat/completions", openrouter, ["openrouter/free"], () => ({ max_tokens: 600, response_format: undefined }));

  return list;
}

const LABEL: Record<ProviderId, string> = { gemini: "Gemini", cloudflare: "Cloudflare", nvidia: "NVIDIA", cerebras: "Cerebras", groq: "Groq", openrouter: "OpenRouter" };
const DEFAULT_COOLDOWN_S = 60;
const MAX_COOLDOWN_S = 3600;

/** model -> time (ms) until which a provider that answered 429 is skipped. */
const cooldownUntil = new Map<string, number>();
export const resetCooldowns = () => cooldownUntil.clear();
const keyOf = (a: Attempt) => `${a.provider}:${a.model}`;

/** Any failure (limit, timeout, outage, bad key, unreadable reply) moves on to the next provider. A 429 also benches that model. */
export async function runChain(attempts: Attempt[], user: string): Promise<BrainResult> {
  const failures: Failure[] = [];
  const deadline = Date.now() + TOTAL_MS;
  for (const [at, a] of attempts.entries()) {
    const left = deadline - Date.now();
    if (left < 500) break;
    const until = cooldownUntil.get(keyOf(a));
    if (until && until > Date.now()) {
      // Still limited: don't spend a round trip (or a log line) finding that out again.
      failures.push({ provider: a.provider, model: a.model, status: 429, retryAfter: Math.ceil((until - Date.now()) / 1000) });
      continue;
    }
    cooldownUntil.delete(keyOf(a));
    const fail = (status: number, retryAfter?: number) => {
      console.warn(`[voice/intent] ${a.provider} ${a.model} failed (${status || "no response"})`);
      failures.push({ provider: a.provider, model: a.model, status, retryAfter });
    };
    try {
      const res = await a.call(user, AbortSignal.timeout(Math.min(TIMEOUT_MS[a.provider], left)));
      if (res.status === 429) {
        const seconds = Math.min(MAX_COOLDOWN_S, Math.max(1, Math.ceil(Number(res.headers.get("retry-after")) || DEFAULT_COOLDOWN_S)));
        cooldownUntil.set(keyOf(a), Date.now() + seconds * 1000);
        const next = attempts.slice(at + 1).find((n) => !((cooldownUntil.get(keyOf(n)) ?? 0) > Date.now()));
        // Said once, when the model goes on the bench.
        console.warn(`[voice/intent] ${a.provider} ${a.model} rate-limited (429) — cooling down ${seconds}s, using ${next ? LABEL[next.provider] : "no other provider"}`);
        failures.push({ provider: a.provider, model: a.model, status: 429, retryAfter: seconds });
        continue;
      }
      if (!res.ok) {
        fail(res.status, Number(res.headers.get("retry-after")) || undefined);
        continue;
      }
      const output: unknown = JSON.parse(jsonText(a.read(await res.json())));
      return { ok: true, provider: a.provider, model: a.model, output };
    } catch {
      fail(0);
    }
  }
  return { ok: false, failures };
}
