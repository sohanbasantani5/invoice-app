import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredAttempts, runChain } from "@/lib/voice/providers";

const ENV = { CEREBRAS_API_KEY: "c", GROQ_API_KEY: "g", GEMINI_API_KEY: "m" };
const openAi = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const limited = () => new Response("{}", { status: 429, headers: { "retry-after": "5" } });

afterEach(() => vi.unstubAllGlobals());

describe("intent provider chain", () => {
  it("orders Gemini, Cloudflare, NVIDIA, Cerebras, Groq, then OpenRouter", () => {
    const all = { ...ENV, CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", NVIDIA_API_KEY: "n", OPENROUTER_API_KEY: "o" };
    expect(configuredAttempts(all).map((a) => `${a.provider}:${a.model}`)).toEqual([
      "gemini:gemini-3.5-flash-lite",
      "cloudflare:@cf/meta/llama-3.1-8b-instruct-awq",
      "cloudflare:@cf/qwen/qwen3.8-27b",
      "nvidia:google/gemma-3-12b-it",
      "cerebras:qwen-3.8-27b",
      "cerebras:gpt-oss-120b",
      "groq:openai/gpt-oss-20b",
      "groq:qwen/qwen3.8-27b",
      "openrouter:openrouter/free",
    ]);
  });

  it("skips providers with missing or blank keys", () => {
    expect(configuredAttempts({ CLOUDFLARE_API_TOKEN: "t", NVIDIA_API_KEY: "  " })).toEqual([]);
    expect(configuredAttempts({ CLOUDFLARE_ACCOUNT_ID: "a" })).toEqual([]);
    expect(configuredAttempts({ NVIDIA_API_KEY: "n", OPENROUTER_API_KEY: "o" }).map((a) => a.provider)).toEqual(["nvidia", "openrouter"]);
  });

  it("sends the token limits and reads JSON wrapped in text", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length < 3 ? new Response("", { status: 410 }) : openAi('<think>{x}</think>Sure: ```json\n{"actions":[]}\n```');
    }));
    const result = await runChain(configuredAttempts({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", NVIDIA_API_KEY: "n" }), "x");
    expect(result).toMatchObject({ ok: true, provider: "nvidia", output: { actions: [] } });
    expect(bodies[2]).toMatchObject({ temperature: 0, max_tokens: 350 });
    expect(bodies[2]).not.toHaveProperty("response_format");
  });

  it("falls through limits, outages and timeouts to the next provider", async () => {
    const replies = [limited, () => new Response("", { status: 503 }), () => Promise.reject(new Error("timeout")), () => openAi('{"actions":[]}')];
    const fetchSpy = vi.fn(async () => replies.shift()!());
    vi.stubGlobal("fetch", fetchSpy);
    const result = await runChain(configuredAttempts({ CEREBRAS_API_KEY: "c", GROQ_API_KEY: "g" }), "x");
    expect(result).toMatchObject({ ok: true, provider: "groq", model: "qwen/qwen3.8-27b" });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("reads Gemini's reply shape", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"actions":[]}' }] } }] }))));
    const result = await runChain(configuredAttempts({ GEMINI_API_KEY: "m" }), "x");
    expect(result).toMatchObject({ ok: true, provider: "gemini", output: { actions: [] } });
  });

  it("reports every failure when none answers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => limited()));
    const result = await runChain(configuredAttempts(ENV), "x");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failures.map((f) => f.status)).toEqual([429, 429, 429, 429, 429]);
  });
});
