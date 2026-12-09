import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { aiMode, buildManualPrompt, PastedReplyProvider, tierConfig } from "@/server/ai";
import { extractPastedJson } from "@/server/ai/manual";

afterEach(() => vi.unstubAllEnvs());

describe("model tiers", () => {
  it("uses Opus for full evaluations and Sonnet for light checks by default", () => {
    vi.stubEnv("ANTHROPIC_MODEL", "");
    vi.stubEnv("ANTHROPIC_MODEL_LIGHT", "");
    expect(tierConfig("examiner")).toEqual({ model: "claude-opus-5-5", effort: "high" });
    expect(tierConfig("light")).toEqual({ model: "claude-sonnet-5-5", effort: "medium" });
  });

  it("can be overridden per tier; an invalid effort falls back to the default", () => {
    vi.stubEnv("ANTHROPIC_MODEL_LIGHT", "claude-haiku-5-5");
    vi.stubEnv("ANTHROPIC_EFFORT_LIGHT", "extreme");
    expect(tierConfig("light")).toEqual({ model: "claude-haiku-5-5", effort: "medium" });
  });
});

describe("AI mode", () => {
  it("is api with a key, manual without one, off when manual mode is disabled", () => {
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    expect(aiMode()).toBe("api");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(aiMode()).toBe("manual");
    vi.stubEnv("AI_MANUAL_MODE", "off");
    expect(aiMode()).toBe("off");
  });
});

describe("manual prompts and pasted replies", () => {
  it("puts the instructions, the request and the JSON schema in one prompt", () => {
    const p = buildManualPrompt({ system: "SYSTEM RULES", user: "STUDENT TEXT", schema: z.object({ verdict: z.enum(["A", "B"]) }) });
    expect(p.indexOf("SYSTEM RULES")).toBeLessThan(p.indexOf("STUDENT TEXT"));
    expect(p).toContain('"verdict"');
    expect(p).toContain("JSON Schema");
  });

  it("extracts JSON from fenced or chatty replies and returns null for non-JSON", () => {
    expect(extractPastedJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractPastedJson('Sure! Here it is:\n```json\n{"a": {"b": 2}}\n```\nGood luck.')).toEqual({ a: { b: 2 } });
    expect(extractPastedJson("I can't help with that.")).toBeNull();
    expect(extractPastedJson('{"a": 1')).toBeNull();
  });

  it("the pasted-reply provider is single-shot and reports no tokens", async () => {
    const p = new PastedReplyProvider('{"x":true}');
    expect(p.singleShot).toBe(true);
    const res = await p.generateJson();
    expect(res).toMatchObject({ json: { x: true }, model: "manual-paste", usage: { inputTokens: 0, outputTokens: 0 } });
    await expect(new PastedReplyProvider("no json here").generateJson()).rejects.toThrow(/no JSON object/);
  });
});
