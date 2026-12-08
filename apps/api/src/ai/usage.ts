import { getEnv } from "../env.js";
import type { LlmUsage } from "../providers/types.js";
import { getSupabaseAdmin } from "../supabase.js";

export function estimateCostUsd(usage: LlmUsage): number {
  const env = getEnv();
  return (usage.inputTokens * env.AI_PRICE_INPUT_PER_MTOK + usage.outputTokens * env.AI_PRICE_OUTPUT_PER_MTOK) / 1_000_000;
}

/** Best-effort: a logging failure must never break the patient's chat. */
export async function logUsage(entry: {
  sessionId: string;
  patientId: string;
  provider: string;
  model: string;
  kind: "turn" | "complete" | "retry" | "stt" | "tts";
  usage: LlmUsage;
  /** Set for voice calls, which are billed per minute / per character, not per token. */
  costUsd?: number;
}): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("ai_usage")
    .insert({
      session_id: entry.sessionId,
      patient_id: entry.patientId,
      provider: entry.provider,
      model: entry.model,
      kind: entry.kind,
      input_tokens: entry.usage.inputTokens,
      output_tokens: entry.usage.outputTokens,
      cost_usd: entry.costUsd ?? estimateCostUsd(entry.usage),
    });
  if (error) console.error("ai_usage insert failed", error.message);
}

export function sttCostUsd(durationMs: number): number {
  return (Math.max(durationMs, 0) / 60_000) * getEnv().VOICE_STT_USD_PER_MIN;
}

export function ttsCostUsd(characters: number): number {
  return (characters / 1000) * getEnv().VOICE_TTS_USD_PER_1K_CHARS;
}
