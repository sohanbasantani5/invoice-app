import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configuredAttempts, resetCooldowns, runChain } from "@/lib/voice/providers";

const ENV = { CEREBRAS_API_KEY: "c", GROQ_API_KEY: "g", GEMINI_API_KEY: "m" };
const openAi = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const limited = () => new Response("{}", { status: 429, headers: { "retry-after": "5" } });

beforeEach(resetCooldowns);
afterEach(() => vi.unstubAllGlobals());

describe("intent provider chain", () => {
  it("orders Groq, NVIDIA, Cloudflare, Gemini, then OpenRouter", () => {
    const all = { GROQ_API_KEY: "g", NVIDIA_API_KEY: "n", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", GEMINI_API_KEY: "m", OPENROUTER_API_KEY: "o" };
    expect(configuredAttempts(all).map((a) => `${a.provider}:${a.model}`)).toEqual([
      "groq:qwen/qwen3.8-27b",
      "groq:openai/gpt-oss-20b",
      "nvidia:nvidia/nemotron-3-ultra-550b-a55b",
      "cloudflare:@cf/qwen/qwen3.8-27b",
      "gemini:gemini-3.5-flash-lite",
      "openrouter:openrouter/free",
    ]);
  });

  it("gives each host its own time limit", async () => {
    const limits: number[] = [];
    const real = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      limits.push(ms);
      return real(ms);
    });
    vi.stubGlobal("fetch", vi.fn(async () => limited()));
    await runChain(configuredAttempts({ GROQ_API_KEY: "g", GROQ_MODEL: "openai/gpt-oss-20b", NVIDIA_API_KEY: "n", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", GEMINI_API_KEY: "m", OPENROUTER_API_KEY: "o" }), "x");
    expect(limits).toEqual([2500, 3500, 3500, 6000, 9000]);
    spy.mockRestore();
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
      return bodies.length < 2 ? new Response("", { status: 410 }) : openAi('<think>{x}</think>Sure: ```json\n{"actions":[]}\n```');
    }));
    const result = await runChain(configuredAttempts({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", NVIDIA_API_KEY: "n" }), "x");
    expect(result).toMatchObject({ ok: true, provider: "cloudflare", output: { actions: [] } });
    expect(bodies[1]).toMatchObject({ temperature: 0, max_tokens: 350 });
    expect(bodies[1]).not.toHaveProperty("response_format");
  });

  it("falls through limits, outages and timeouts to the next provider", async () => {
    const replies = [limited, () => new Response("", { status: 503 }), () => Promise.reject(new Error("timeout")), () => openAi('{"actions":[]}')];
    const fetchSpy = vi.fn(async () => replies.shift()!());
    vi.stubGlobal("fetch", fetchSpy);
    const result = await runChain(configuredAttempts({ CEREBRAS_API_KEY: "c", GROQ_API_KEY: "g" }), "x");
    expect(result).toMatchObject({ ok: true, provider: "cerebras", model: "gpt-oss-120b" });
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
