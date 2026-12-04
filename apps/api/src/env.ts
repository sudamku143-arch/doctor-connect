import { z } from "zod";

const EnvSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  // Empty / placeholder key => demo mode (scripted questions, no real AI). See providers/demo.ts.
  ANTHROPIC_API_KEY: z.string().default(""),
  AI_DEMO_MODE: z.enum(["true", "false"]).default("false"),
  AI_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  AI_PRICE_INPUT_PER_MTOK: z.coerce.number().nonnegative().default(0.1),
  AI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().nonnegative().default(0.5),
  SARVAM_API_KEY: z.string().optional(),
  AI_MAX_TURNS: z.coerce.number().int().min(2).max(40).default(12),
  AI_FREE_DAILY_SESSIONS: z.coerce.number().int().min(0).default(3),
  CORS_ORIGINS: z.string().default(""),
  PORT: z.coerce.number().int().default(4000),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

/** Reads and validates env vars once. Fails fast with a readable message on Render. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid or missing environment variables: ${missing}. See apps/api/.env.example.`);
  }
  cached = parsed.data;
  return cached;
}
