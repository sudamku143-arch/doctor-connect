import type { SttProvider, SttRequest, SttResult, TtsProvider } from "./types.js";

// Sarvam AI (https://docs.sarvam.ai). Indian-language speech: Odia, Hindi,
// English and more. Both calls authenticate with the "api-subscription-key"
// header. The key lives only on the server (Render env), never in the app.

const BASE_URL = "https://api.sarvam.ai";
const TIMEOUT_MS = 30_000;

// Sarvam's TTS accepts these language codes (STT accepts more).
const TTS_LANGUAGES = new Set(["bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"]);
const TTS_MAX_CHARS = 2500;

export class SarvamError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call(apiKey: string, path: string, init: { body: FormData | string; json?: boolean }): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "api-subscription-key": apiKey, ...(init.json ? { "content-type": "application/json" } : {}) },
    body: init.body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } };
  if (!res.ok) {
    // Never include the request (patient audio/text) in the error, only Sarvam's message.
    throw new SarvamError(res.status, `Sarvam ${path} failed (${res.status}): ${json.error?.code ?? ""} ${json.error?.message ?? ""}`.trim());
  }
  return json;
}

function fileNameFor(mimeType: string): string {
  if (mimeType.includes("wav")) return "audio.wav";
  if (mimeType.includes("webm")) return "audio.webm";
  if (mimeType.includes("ogg") || mimeType.includes("opus")) return "audio.ogg";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "audio.mp3";
  if (mimeType.includes("aac")) return "audio.aac";
  return "audio.m4a"; // expo-audio records AAC in an m4a/mp4 container on both iOS and Android
}

export class SarvamSttProvider implements SttProvider {
  readonly name = "sarvam";

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly mode: string,
  ) {}

  async transcribe(request: SttRequest): Promise<SttResult> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(request.audio)], { type: request.mimeType }), fileNameFor(request.mimeType));
    form.append("model", this.model);
    form.append("language_code", request.languageCode ?? "unknown");
    if (this.model.startsWith("saaras")) form.append("mode", this.mode);

    const json = (await call(this.apiKey, "/speech-to-text", { body: form })) as { transcript?: string; language_code?: string | null };
    return { text: (json.transcript ?? "").trim(), languageCode: json.language_code ?? null };
  }
}

export class SarvamTtsProvider implements TtsProvider {
  readonly name = "sarvam";

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly speaker: string,
  ) {}

  async synthesize(text: string, languageCode: string): Promise<{ audio: Buffer; mimeType: string } | null> {
    if (!TTS_LANGUAGES.has(languageCode)) return null;
    const json = (await call(this.apiKey, "/text-to-speech", {
      json: true,
      body: JSON.stringify({
        text: text.slice(0, TTS_MAX_CHARS),
        language_code: languageCode,
        model: this.model,
        speaker: this.speaker,
        pace: 0.95, // a little slower: many users are elderly or hear it on a phone speaker
        output_audio_codec: "mp3",
        speech_sample_rate: 24000,
      }),
    })) as { audios?: string[] };
    const audio = (json.audios ?? []).join("");
    if (!audio) return null;
    return { audio: Buffer.from(audio, "base64"), mimeType: "audio/mpeg" };
  }
}
