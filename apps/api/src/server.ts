import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { getEnv } from "./env.js";
import { AnthropicLlmProvider } from "./providers/anthropic.js";
import { DemoLlmProvider } from "./providers/demo.js";
import type { LlmProvider } from "./providers/types.js";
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

export async function buildServer(deps: { llm?: LlmProvider } = {}) {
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
  await app.register(async (scope) => aiRoutes(scope, { llm }));

  return app;
}
