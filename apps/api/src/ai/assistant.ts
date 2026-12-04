import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LanguagePack } from "../languagePacks.js";
import type { LlmMessage, LlmProvider, LlmUsage } from "../providers/types.js";
import { findMedicineViolations } from "../safety/medicineGuard.js";
import { EMPTY_SUMMARY, TURN_JSON_SCHEMA, TurnSchema, type TriageSummary, type TurnOutput } from "./schema.js";

export const PROMPT_VERSION = "health_assistant_v1";

const here = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_FILE = path.resolve(here, "..", "..", "prompts", `${PROMPT_VERSION}.md`);

let basePrompt: string | null = null;
function getBasePrompt(): string {
  if (!basePrompt) basePrompt = readFileSync(PROMPT_FILE, "utf8");
  return basePrompt;
}

export interface PromptContext {
  pack: LanguagePack;
  specialtyCodes: string[];
  maxTurns: number;
  turnsUsed: number;
  finalTriage: boolean;
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const lines = [
    getBasePrompt().trim(),
    "",
    "## This conversation",
    `- Language: ${ctx.pack.label}. ${ctx.pack.llm_instruction}`,
    `- Allowed specialist codes: ${ctx.specialtyCodes.join(", ")}`,
    `- Turns used: ${ctx.turnsUsed} of ${ctx.maxTurns}.`,
  ];
  if (ctx.finalTriage) {
    lines.push(
      "- FINAL STEP: the patient asked for their result (or the turns are used up). Do not ask anything more: set next_question to null, ready_for_triage to true, and give your best urgency (not \"unknown\" unless there is truly nothing to go on), specialist_code and specialist_reason. `reply` is one or two sentences telling them which kind of doctor to see and how soon.",
    );
  }
  return lines.join("\n");
}

/** Every field the patient will read. These must never contain a medicine name or dose. */
function patientFacingText(output: TurnOutput): string {
  return [output.reply, output.next_question ?? "", output.specialist_reason].join("\n");
}

export type ValidationResult = { ok: true; output: TurnOutput } | { ok: false; reason: string };

export function validateTurnOutput(rawText: string, specialtyCodes: string[]): ValidationResult {
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  const parsed = TurnSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: `schema: ${parsed.error.issues[0]?.message ?? "invalid"}` };

  const violations = findMedicineViolations(patientFacingText(parsed.data));
  if (violations.length > 0) {
    return { ok: false, reason: `medicine_or_dose: ${violations.map((v) => v.match).join(", ")}` };
  }

  const output = parsed.data;
  if (output.specialist_code && !specialtyCodes.includes(output.specialist_code)) {
    output.specialist_code = null; // unknown code: drop it rather than reject the whole turn
  }
  return { ok: true, output };
}

export interface TurnResult {
  output: TurnOutput;
  /** true when both attempts failed and a canned safe reply was used. */
  usedFallback: boolean;
  attempts: { usage: LlmUsage; rejected: string | null }[];
}

export function fallbackOutput(pack: LanguagePack, previousSummary: TriageSummary | null, finalTriage: boolean): TurnOutput {
  return {
    reply: pack.fallback_reply,
    next_question: null,
    red_flags: [],
    urgency: "unknown",
    specialist_code: finalTriage ? "general-physician" : null,
    specialist_reason: "",
    ready_for_triage: finalTriage,
    summary: previousSummary ?? EMPTY_SUMMARY,
  };
}

/**
 * One assistant turn: call the LLM, validate (JSON + schema + medicine/dose
 * guard), retry once with the rejection reason, else fall back to a canned
 * safe reply. Provider errors propagate to the route (HTTP 502).
 */
export async function runAssistantTurn(
  llm: LlmProvider,
  ctx: PromptContext,
  history: LlmMessage[],
  previousSummary: TriageSummary | null,
): Promise<TurnResult> {
  const system = buildSystemPrompt(ctx);
  const attempts: TurnResult["attempts"] = [];
  let messages = history;

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await llm.generateJson({ system, messages, jsonSchema: TURN_JSON_SCHEMA, maxTokens: 2500 });

    if (response.finish === "refusal") {
      attempts.push({ usage: response.usage, rejected: "refusal" });
      break; // retrying a refusal with the same input won't help
    }

    const result =
      response.finish === "truncated" ? ({ ok: false, reason: "truncated" } as const) : validateTurnOutput(response.text, ctx.specialtyCodes);
    attempts.push({ usage: response.usage, rejected: result.ok ? null : result.reason });
    if (result.ok) return { output: result.output, usedFallback: false, attempts };

    messages = [
      ...history,
      { role: "assistant", content: response.text || "{}" },
      {
        role: "user",
        content:
          `[system check] Your previous answer was rejected (${result.reason}). ` +
          "Answer again with the full JSON object. Do not include any medicine name, brand, dose, or diagnosis in reply, next_question or specialist_reason.",
      },
    ];
  }

  return { output: fallbackOutput(ctx.pack, previousSummary, ctx.finalTriage), usedFallback: true, attempts };
}
