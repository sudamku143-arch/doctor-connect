import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.SUPABASE_URL ??= "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-key";
  process.env.ANTHROPIC_API_KEY ??= "test-key";
});

describe("server", () => {
  it("serves health, languages, and rejects unauthenticated AI calls", async () => {
    const { buildServer } = await import("../src/server.js");
    const app = await buildServer({
      llm: { name: "fake", model: "fake", generateJson: async () => ({ text: "{}", finish: "ok", usage: { inputTokens: 0, outputTokens: 0 } }) },
    });

    expect((await app.inject({ method: "GET", url: "/health" })).json()).toEqual({ ok: true });

    const langs = (await app.inject({ method: "GET", url: "/ai/languages" })).json() as { languages: { code: string; ui: Record<string, unknown> }[] };
    expect(langs.languages.map((l) => l.code)).toEqual(["or", "hinglish", "hi", "en"]);
    expect(langs.languages[0]?.ui.disclaimer).toBeTruthy();
    expect(JSON.stringify(langs)).not.toContain("red_flags"); // rule lists stay server-side

    const res = await app.inject({ method: "POST", url: "/ai/session", payload: { language: "hi" } });
    expect(res.statusCode).toBe(401);
    await app.close();
  });
});
