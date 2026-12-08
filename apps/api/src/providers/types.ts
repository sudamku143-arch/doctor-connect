// Every AI vendor sits behind one of these small interfaces so it can be
// swapped (Bhashini, Gemini, ...) by adding an adapter, without touching the
// routes or the safety checks.

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmJsonRequest {
  system: string;
  messages: LlmMessage[];
  /** JSON Schema the provider should constrain its output to (if it supports that). */
  jsonSchema: Record<string, unknown>;
  maxTokens: number;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmJsonResponse {
  /** Raw JSON text. The caller parses + validates it; providers are not trusted. */
  text: string;
  usage: LlmUsage;
  /** "ok" | "refusal" | "truncated" */
  finish: "ok" | "refusal" | "truncated";
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateJson(request: LlmJsonRequest): Promise<LlmJsonResponse>;
}

// Voice (Phase B). Sarvam adapters in providers/sarvam.ts, demo STT in providers/demoVoice.ts.

export interface SttRequest {
  audio: Buffer;
  mimeType: string;
  /** BCP-47 code from the language pack (e.g. "od-IN"), or null to auto-detect. */
  languageCode: string | null;
  /** Chat language (e.g. "hinglish"). Only the demo provider uses it. */
  chatLanguage: string;
  /** How many patient messages the chat already has. Only the demo provider uses it. */
  patientTurns: number;
}

export interface SttResult {
  text: string;
  /** Detected language code (e.g. "od-IN"), when the vendor reports one. */
  languageCode: string | null;
}

export interface SttProvider {
  readonly name: string;
  readonly model: string;
  transcribe(request: SttRequest): Promise<SttResult>;
}

export interface TtsProvider {
  readonly name: string;
  readonly model: string;
  /** Returns null when the language has no voice - the app then reads it with the phone's own voice. */
  synthesize(text: string, languageCode: string): Promise<{ audio: Buffer; mimeType: string } | null>;
}
