import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Language packs live in apps/api/language-packs/*.json. Adding a language
// (Bengali, Telugu, ...) = dropping in a new JSON file with the same shape.
// No code change, no app release: the Expo app fetches UI strings from
// GET /ai/languages.

const RedFlagRuleSchema = z.union([
  z.object({ id: z.string(), phrases: z.array(z.string()).min(1) }),
  z.object({ id: z.string(), all: z.array(z.array(z.string()).min(1)).min(2) }),
]);
export type RedFlagRule = z.infer<typeof RedFlagRuleSchema>;

const LanguagePackSchema = z.object({
  code: z.string(),
  label: z.string(),
  native_label: z.string(),
  order: z.number().default(99),
  review_note: z.string().optional(),
  llm_instruction: z.string(),
  stt_code: z.string().nullable().optional(),
  tts_code: z.string().nullable().optional(),
  ui: z.record(z.union([z.string(), z.array(z.string())])),
  greeting: z.string(),
  fallback_reply: z.string(),
  refusal_reply: z.string(),
  negations: z.object({
    before: z.array(z.string()),
    after: z.array(z.string()),
    terminators: z.array(z.string()),
  }),
  red_flags: z.array(RedFlagRuleSchema),
});
export type LanguagePack = z.infer<typeof LanguagePackSchema>;

const here = path.dirname(fileURLToPath(import.meta.url));
export const LANGUAGE_PACKS_DIR = path.resolve(here, "..", "language-packs");

let cache: Map<string, LanguagePack> | null = null;

export function loadLanguagePacks(dir = LANGUAGE_PACKS_DIR): Map<string, LanguagePack> {
  if (cache && dir === LANGUAGE_PACKS_DIR) return cache;
  const packs = new Map<string, LanguagePack>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const raw: unknown = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
    const parsed = LanguagePackSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid language pack ${file}: ${parsed.error.message}`);
    }
    packs.set(parsed.data.code, parsed.data);
  }
  if (dir === LANGUAGE_PACKS_DIR) cache = packs;
  return packs;
}

export function getLanguagePack(code: string): LanguagePack | undefined {
  return loadLanguagePacks().get(code);
}

/** What the app needs: labels + UI strings. Red-flag lists stay server-side. */
export function publicLanguageList() {
  return [...loadLanguagePacks().values()]
    .sort((a, b) => a.order - b.order)
    .map((p) => ({
      code: p.code,
      label: p.label,
      native_label: p.native_label,
      ui: p.ui,
      voice: { stt: Boolean(p.stt_code), tts: Boolean(p.tts_code) },
    }));
}
