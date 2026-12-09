import type { z } from "zod";

/**
 * Provider-neutral contract for structured JSON generation.
 * Implementations: AnthropicProvider (production), FakeProvider (tests / E2E only).
 */
export interface JsonRequest {
  /** Stable, version-controlled system prompt (cacheable prefix). */
  system: string;
  /** Per-request content: the task prompt and the student's text. */
  user: string;
  /** Wire schema the reply must follow (sent as a JSON-schema output format where supported). */
  schema: z.ZodType;
  maxTokens: number;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export interface JsonResult {
  /** Parsed JSON, or null when the reply was not valid JSON. Still untrusted: validate it. */
  json: unknown | null;
  model: string;
  usage: TokenUsage;
  latencyMs: number;
}

export type LlmErrorKind = "REFUSED" | "TRUNCATED" | "UNAVAILABLE" | "RATE_LIMITED" | "ERROR";

export class LlmError extends Error {
  constructor(
    public kind: LlmErrorKind,
    message: string,
    public usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    public model?: string,
  ) {
    super(message);
  }
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** True when a second attempt cannot produce a different reply (manual paste): no retry. */
  readonly singleShot?: boolean;
  generateJson(req: JsonRequest): Promise<JsonResult>;
}

export function parseJsonText(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
