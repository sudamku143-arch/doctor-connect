import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoSttProvider } from "../src/providers/demoVoice.js";
import { SarvamError, SarvamSttProvider, SarvamTtsProvider } from "../src/providers/sarvam.js";
import { createRedFlagDetector } from "../src/safety/redFlags.js";
import { loadLanguagePacks } from "../src/languagePacks.js";
import { findMedicineViolations } from "../src/safety/medicineGuard.js";

beforeAll(() => {
  process.env.SUPABASE_URL ??= "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-key";
});

afterEach(() => vi.unstubAllGlobals());

const audio = Buffer.alloc(2000, 1);

describe("demo STT", () => {
  const stt = new DemoSttProvider();

  it("walks through the demo script in each language", async () => {
    for (const lang of ["or", "hi", "hinglish", "en"]) {
      const first = await stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: null, chatLanguage: lang, patientTurns: 0 });
      const second = await stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: null, chatLanguage: lang, patientTurns: 1 });
      const late = await stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: null, chatLanguage: lang, patientTurns: 99 });
      expect(first.text.length).toBeGreaterThan(5);
      expect(second.text).not.toEqual(first.text);
      expect(late.text.length).toBeGreaterThan(0);
    }
  });

  it("sample answers trigger no red flag and name no medicine", async () => {
    const detector = createRedFlagDetector(loadLanguagePacks().values(), []);
    for (const lang of ["or", "hi", "hinglish", "en"]) {
      for (let turn = 0; turn < 5; turn++) {
        const { text } = await stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: null, chatLanguage: lang, patientTurns: turn });
        expect(detector.detect(text)).toEqual([]);
        expect(findMedicineViolations(text)).toEqual([]);
      }
    }
  });
});

describe("Sarvam adapters", () => {
  it("STT sends multipart with key header, model and language", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const form = init.body as FormData;
      expect((init.headers as Record<string, string>)["api-subscription-key"]).toBe("sk_test_123456");
      expect(form.get("model")).toBe("saaras:v4");
      expect(form.get("language_code")).toBe("od-IN");
      expect(form.get("mode")).toBe("transcribe");
      expect(form.get("file")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({ request_id: "r1", transcript: " ମୋର ଜ୍ୱର ", language_code: "od-IN" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const stt = new SarvamSttProvider("sk_test_123456", "saaras:v4", "transcribe");
    const result = await stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: "od-IN", chatLanguage: "or", patientTurns: 0 });
    expect(result).toEqual({ text: "ମୋର ଜ୍ୱର", languageCode: "od-IN" });
    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.sarvam.ai/speech-to-text");
  });

  it("STT surfaces vendor errors without the audio", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "invalid_api_key_error", message: "bad key" } }), { status: 403 })));
    const stt = new SarvamSttProvider("sk_bad_key_000", "saaras:v4", "transcribe");
    await expect(stt.transcribe({ audio, mimeType: "audio/mp4", languageCode: "hi-IN", chatLanguage: "hi", patientTurns: 0 })).rejects.toBeInstanceOf(SarvamError);
  });

  it("TTS posts JSON text and decodes the base64 audio", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body).toMatchObject({ text: "नमस्ते", language_code: "hi-IN", model: "bulbul:v3", speaker: "priya", output_audio_codec: "mp3" });
      return new Response(JSON.stringify({ request_id: "r2", audios: [Buffer.from("fake-mp3").toString("base64")] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const tts = new SarvamTtsProvider("sk_test_123456", "bulbul:v3", "priya");
    const out = await tts.synthesize("नमस्ते", "hi-IN");
    expect(out?.mimeType).toBe("audio/mpeg");
    expect(out?.audio.toString()).toBe("fake-mp3");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.sarvam.ai/text-to-speech");
  });

  it("TTS returns null for a language Sarvam can't speak, without calling it", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const tts = new SarvamTtsProvider("sk_test_123456", "bulbul:v3", "priya");
    expect(await tts.synthesize("hello", "xx-IN")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("voice routes", () => {
  it("advertises voice settings and requires sign-in", async () => {
    const { buildServer } = await import("../src/server.js");
    const app = await buildServer({
      llm: { name: "fake", model: "fake", generateJson: async () => ({ text: "{}", finish: "ok", usage: { inputTokens: 0, outputTokens: 0 } }) },
      stt: new DemoSttProvider(),
      tts: null,
    });

    const langs = (await app.inject({ method: "GET", url: "/ai/languages" })).json() as {
      voice: { enabled: boolean; demo: boolean; tts: string; max_seconds: number };
      languages: { ui: Record<string, unknown> }[];
    };
    expect(langs.voice).toEqual({ enabled: true, demo: true, tts: "device", max_seconds: 60 });
    expect(langs.languages.every((l) => typeof l.ui.voice_tap_to_speak === "string")).toBe(true);

    const id = "00000000-0000-4000-8000-000000000000";
    expect((await app.inject({ method: "POST", url: `/ai/session/${id}/transcribe`, payload: {} })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: `/ai/session/${id}/speak`, payload: { text: "hi" } })).statusCode).toBe(401);
    await app.close();
  });
});
