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

// Phase A2 (voice). Interfaces only for now - Sarvam adapters come next.
export interface SttProvider {
  readonly name: string;
  /** Returns the transcript and the detected language code (e.g. "od-IN"). */
  transcribe(audio: Buffer, mimeType: string): Promise<{ text: string; languageCode: string | null }>;
}

export interface TtsProvider {
  readonly name: string;
  /** Returns null when the language has no voice - the app then shows text only. */
  synthesize(text: string, languageCode: string): Promise<{ audio: Buffer; mimeType: string } | null>;
}
