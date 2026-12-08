import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { getEnv } from "./env.js";
import { AnthropicLlmProvider } from "./providers/anthropic.js";
import { DemoLlmProvider } from "./providers/demo.js";
import { DemoSttProvider } from "./providers/demoVoice.js";
import { SarvamSttProvider, SarvamTtsProvider } from "./providers/sarvam.js";
import type { LlmProvider, SttProvider, TtsProvider } from "./providers/types.js";
import { aiRoutes } from "./routes/ai.js";

/** True when there is no usable LLM key (or demo mode is forced): the app then runs on the scripted demo provider. */
export function isDemoMode(): boolean {
  const env = getEnv();
  return env.AI_DEMO_MODE === "true" || !env.ANTHROPIC_API_KEY.startsWith("sk-");
}

export function createLlmProvider(): LlmProvider {
  const env = getEnv();
  if (isDemoMode()) return new DemoLlmProvider();
  return new AnthropicLlmProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL);
}

/** True when there is no Sarvam key: the mic returns sample answers, replies use the phone's voice. */
export function isVoiceDemoMode(): boolean {
  const key = getEnv().SARVAM_API_KEY.trim();
  return key.length < 10 || key.toLowerCase().includes("your");
}

export function createVoiceProviders(): { stt: SttProvider; tts: TtsProvider | null } {
  const env = getEnv();
  if (isVoiceDemoMode()) return { stt: new DemoSttProvider(), tts: null };
  return {
    stt: new SarvamSttProvider(env.SARVAM_API_KEY.trim(), env.SARVAM_STT_MODEL, env.SARVAM_STT_MODE),
    tts: new SarvamTtsProvider(env.SARVAM_API_KEY.trim(), env.SARVAM_TTS_MODEL, env.SARVAM_TTS_SPEAKER),
  };
}

export async function buildServer(deps: { llm?: LlmProvider; stt?: SttProvider; tts?: TtsProvider | null } = {}) {
  const env = getEnv();
  const app = Fastify({
    logger: {
      level: "info",
      // Never log request bodies (they contain health data) or auth headers.
      redact: ["req.headers.authorization"],
    },
    trustProxy: true, // Render sits behind a proxy
    bodyLimit: 64 * 1024,
  });

  const origins = env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false });

  // Per-user limit: keyed by patient id once authenticated (auth runs in onRequest, before this).
  await app.register(rateLimit, {
    global: false,
    hook: "preHandler",
    keyGenerator: (request) => request.patient?.userId ?? request.ip,
  });

  app.get("/health", async () => ({ ok: true }));

  const llm = deps.llm ?? createLlmProvider();
  if (llm.name === "demo") app.log.warn("AI DEMO MODE: no ANTHROPIC_API_KEY set - using scripted questions, not a real AI.");
  const voice = deps.stt ? { stt: deps.stt, tts: deps.tts ?? null } : createVoiceProviders();
  if (voice.stt.name === "demo") app.log.warn("VOICE DEMO MODE: no SARVAM_API_KEY set - mic returns sample answers, replies use the phone's voice.");
  await app.register(async (scope) => aiRoutes(scope, { llm, stt: voice.stt, tts: voice.tts }));

  return app;
}
