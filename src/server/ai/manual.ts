import { z } from "zod";
import { LlmError, parseJsonText, type JsonRequest, type JsonResult, type LlmProvider } from "./provider";

/**
 * Manual ("copy and paste") mode, used when no API key is configured.
 * The app shows the student one prompt to paste into their own Claude chat; the student pastes the
 * reply back and it goes through exactly the same validation as an API reply. No model is called by
 * the server, so manual mode has no API cost and no daily budget.
 *
 * Integrity: the student controls the pasted text, so manual results are self-reported. They are
 * stored with provider "manual" and labelled in the UI. Answer keys are never put in a manual prompt.
 */
export const MANUAL_PROVIDER = "manual";
export const MAX_PASTED_REPLY_CHARS = 60_000;

/** One self-contained prompt for a chat window: the system instructions, the request, the reply format. */
export function buildManualPrompt(req: Pick<JsonRequest, "system" | "user" | "schema">): string {
  const schema = JSON.stringify(z.toJSONSchema(req.schema), null, 1);
  return [
    req.system.trim(),
    "",
    "=====",
    "",
    req.user.trim(),
    "",
    "=====",
    "",
    "Reply with ONE JSON object only (no text before or after it, no markdown), valid against this JSON Schema:",
    schema,
  ].join("\n");
}

/** Pulls the JSON object out of a pasted chat reply (tolerates ```json fences and text around it). */
export function extractPastedJson(text: string): unknown | null {
  const t = text.trim();
  const direct = parseJsonText(t);
  if (direct !== null && typeof direct === "object") return direct;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return parseJsonText(t.slice(start, end + 1));
}

/** A provider that "answers" with the reply the student pasted. Single-shot: there is nothing to retry. */
export class PastedReplyProvider implements LlmProvider {
  readonly name = MANUAL_PROVIDER;
  readonly model = "manual-paste";
  readonly singleShot = true;

  constructor(private readonly pasted: string) {}

  async generateJson(): Promise<JsonResult> {
    const json = extractPastedJson(this.pasted);
    if (json === null) throw new LlmError("ERROR", "no JSON object was found in it");
    return {
      json,
      model: this.model,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
      latencyMs: 0,
    };
  }
}
