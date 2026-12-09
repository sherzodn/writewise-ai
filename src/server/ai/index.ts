import { AnthropicProvider } from "./anthropic";
import { FakeProvider, type FakeMode } from "./fake";
import type { LlmProvider } from "./provider";

export { LlmError, type LlmProvider } from "./provider";
export { PROMPTS, promptHash } from "./prompts";
export { buildManualPrompt, MANUAL_PROVIDER, MAX_PASTED_REPLY_CHARS, PastedReplyProvider } from "./manual";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * AI configuration (server-only environment):
 * - LLM_PROVIDER: "anthropic" (default) | "fake" (tests/E2E only; refused when NODE_ENV=production)
 * - ANTHROPIC_API_KEY: required for "anthropic" (never NEXT_PUBLIC_)
 * - Two model tiers:
 *   - "examiner" (full Task 1/Task 2 evaluation): ANTHROPIC_MODEL (default claude-opus-5-5), ANTHROPIC_EFFORT (default high)
 *   - "light" (revision checks, Sentence Gym, Paragraph Lab): ANTHROPIC_MODEL_LIGHT (default claude-sonnet-5-5),
 *     ANTHROPIC_EFFORT_LIGHT (default medium)
 * - AI_MANUAL_MODE: "on" (default) | "off". Without an API key, "on" offers the copy-and-paste flow (manual.ts).
 */
export type ModelTier = "examiner" | "light";
export type AiMode = "api" | "manual" | "off";

export function providerName(): "anthropic" | "fake" {
  return process.env.LLM_PROVIDER === "fake" ? "fake" : "anthropic";
}

/** True when the server itself can call a model (API key, or the fake provider outside production). */
export function isAiConfigured(): boolean {
  if (providerName() === "fake") return process.env.NODE_ENV !== "production";
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** How AI marking works on this server: by API, by the student's own Claude chat (copy/paste), or not at all. */
export function aiMode(): AiMode {
  if (isAiConfigured()) return "api";
  return process.env.AI_MANUAL_MODE === "off" ? "off" : "manual";
}

const TIER_DEFAULTS: Record<ModelTier, { model: string; effort: Effort; modelEnv: string; effortEnv: string }> = {
  examiner: { model: "claude-opus-5-5", effort: "high", modelEnv: "ANTHROPIC_MODEL", effortEnv: "ANTHROPIC_EFFORT" },
  light: { model: "claude-sonnet-5-5", effort: "medium", modelEnv: "ANTHROPIC_MODEL_LIGHT", effortEnv: "ANTHROPIC_EFFORT_LIGHT" },
};
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function tierConfig(tier: ModelTier): { model: string; effort: Effort } {
  const d = TIER_DEFAULTS[tier];
  const effort = process.env[d.effortEnv] as Effort | undefined;
  return { model: process.env[d.modelEnv] || d.model, effort: effort && EFFORTS.includes(effort) ? effort : d.effort };
}

const cached = new Map<ModelTier, LlmProvider>();

export function getProvider(tier: ModelTier = "examiner"): LlmProvider {
  const hit = cached.get(tier);
  if (hit) return hit;
  let provider: LlmProvider;
  if (providerName() === "fake") {
    if (process.env.NODE_ENV === "production") throw new Error("LLM_PROVIDER=fake is not allowed in production");
    provider = new FakeProvider((process.env.FAKE_LLM_MODE as FakeMode | undefined) ?? "ok");
  } else {
    provider = new AnthropicProvider(tierConfig(tier));
  }
  cached.set(tier, provider);
  return provider;
}
