import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredAttempts, runChain } from "@/lib/voice/providers";

const ENV = { CEREBRAS_API_KEY: "c", GROQ_API_KEY: "g", GEMINI_API_KEY: "m" };
const openAi = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const limited = () => new Response("{}", { status: 429, headers: { "retry-after": "5" } });

afterEach(() => vi.unstubAllGlobals());

describe("intent provider chain", () => {
  it("orders Cerebras, then both Groq models, then Gemini", () => {
    expect(configuredAttempts(ENV).map((a) => `${a.provider}:${a.model}`)).toEqual([
      "cerebras:qwen-3.8-27b",
      "cerebras:gpt-oss-120b",
      "groq:openai/gpt-oss-20b",
      "groq:qwen/qwen3.8-27b",
      "gemini:gemini-3.5-flash-lite",
    ]);
    expect(configuredAttempts({ GROQ_API_KEY: "g" })).toHaveLength(2);
    expect(configuredAttempts({ GEMINI_API_KEY: "  " })).toEqual([]);
  });

  it("falls through limits, outages and timeouts to the next provider", async () => {
    const replies = [limited, () => new Response("", { status: 503 }), () => Promise.reject(new Error("timeout")), () => openAi('{"actions":[]}')];
    const fetchSpy = vi.fn(async () => replies.shift()!());
    vi.stubGlobal("fetch", fetchSpy);
    const result = await runChain(configuredAttempts(ENV), "x");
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
