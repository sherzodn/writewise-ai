import { AnthropicProvider } from "./anthropic";
import { FakeProvider, type FakeMode } from "./fake";
import type { LlmProvider } from "./provider";

export { LlmError, type LlmProvider } from "./provider";
export { PROMPTS, promptHash } from "./prompts";

/**
 * AI configuration (server-only environment):
 * - LLM_PROVIDER: "anthropic" (default) | "fake" (tests/E2E only; refused when NODE_ENV=production)
 * - ANTHROPIC_API_KEY: required for "anthropic" (never NEXT_PUBLIC_)
 * - ANTHROPIC_MODEL (default claude-opus-5-5), ANTHROPIC_EFFORT (default high)
 */
export function providerName(): "anthropic" | "fake" {
  return process.env.LLM_PROVIDER === "fake" ? "fake" : "anthropic";
}

export function isAiConfigured(): boolean {
  if (providerName() === "fake") return process.env.NODE_ENV !== "production";
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

let cached: LlmProvider | null = null;

export function getProvider(): LlmProvider {
  if (cached) return cached;
  if (providerName() === "fake") {
    if (process.env.NODE_ENV === "production") throw new Error("LLM_PROVIDER=fake is not allowed in production");
    cached = new FakeProvider((process.env.FAKE_LLM_MODE as FakeMode | undefined) ?? "ok");
  } else {
    const effort = process.env.ANTHROPIC_EFFORT as "low" | "medium" | "high" | "xhigh" | "max" | undefined;
    cached = new AnthropicProvider({ model: process.env.ANTHROPIC_MODEL || undefined, effort });
  }
  return cached;
}
