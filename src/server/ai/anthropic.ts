import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { LlmError, parseJsonText, type JsonRequest, type JsonResult, type LlmProvider, type TokenUsage } from "./provider";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AnthropicOptions {
  model?: string;
  effort?: Effort;
  client?: Anthropic;
}

/**
 * Claude via the official SDK. Server-only: credentials come from ANTHROPIC_API_KEY (or the SDK's
 * other standard sources) and never reach the browser.
 * - Structured outputs (`output_config.format`) constrain the reply to the wire schema.
 * - Streaming + finalMessage() avoids HTTP timeouts on long evaluations.
 * - Server-side refusal fallbacks are enabled; a final `refusal` is surfaced as LlmError("REFUSED").
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  readonly model: string;
  private readonly effort: Effort;
  private readonly client: Anthropic;

  constructor(opts: AnthropicOptions = {}) {
    this.model = opts.model ?? "claude-opus-5-5";
    this.effort = opts.effort ?? "high";
    this.client = opts.client ?? new Anthropic({ maxRetries: 2, timeout: 5 * 60_000 });
  }

  async generateJson(req: JsonRequest): Promise<JsonResult> {
    const started = Date.now();
    const format = zodOutputFormat(req.schema);
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await this.client.beta.messages
        .stream({
          model: this.model,
          max_tokens: req.maxTokens,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: req.user }],
          output_config: { effort: this.effort, format: { type: "json_schema", schema: format.schema } },
        })
        .finalMessage();
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new LlmError("RATE_LIMITED", "The AI service is busy (rate limited).");
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
        throw new LlmError("UNAVAILABLE", "The AI service rejected the credentials.");
      if (e instanceof Anthropic.APIError) throw new LlmError("ERROR", `AI service error ${e.status ?? ""}: ${e.message}`.trim());
      throw new LlmError("ERROR", e instanceof Error ? e.message : "Unknown AI error");
    }

    const usage: TokenUsage = {
      inputTokens: (message.usage.input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0),
      outputTokens: message.usage.output_tokens ?? 0,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    };
    const latencyMs = Date.now() - started;
    if (message.stop_reason === "refusal") throw new LlmError("REFUSED", "The model declined to evaluate this text.", usage, message.model);
    if (message.stop_reason === "max_tokens") throw new LlmError("TRUNCATED", "The evaluation was cut off (max_tokens).", usage, message.model);

    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { json: parseJsonText(text), model: message.model, usage, latencyMs };
  }
}
