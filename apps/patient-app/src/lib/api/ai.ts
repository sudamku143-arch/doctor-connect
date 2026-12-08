import { supabase } from "@/lib/supabase/client";

// The AI assistant runs on our own backend (apps/api on Render). The app only
// sends the signed-in user's Supabase access token - no AI keys live here.
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");

export type Urgency = "emergency" | "today" | "routine" | "unknown";

export interface AiLanguage {
  code: string;
  label: string;
  native_label: string;
  ui: Record<string, string | string[]>;
  voice: { stt: boolean; tts: boolean };
}

export interface AiChatMessage {
  role: "patient" | "ai" | "system";
  content: string;
}

export interface AiSpecialist {
  code: string;
  name_en: string;
  name_hi: string | null;
  name_or: string | null;
}

export interface AiSessionResult {
  id: string;
  status: "active" | "completed" | "emergency";
  language: string;
  urgency: Urgency | null;
  red_flags: string[];
  specialist: AiSpecialist | null;
  specialist_reason: string | null;
  turn_count: number;
}

export interface AiClinicOption {
  doctorClinicId: string;
  doctor: { id: string; fullName: string; qualification: string; registrationNumber: string; photoUrl: string | null };
  clinic: { id: string; name: string; address: string; city: string };
  consultationFee: number;
  distanceKm: number | null;
  nextSlot: { date: string; startTime: string } | null;
  video: boolean;
  physical: boolean;
}

export type SendMessageResult =
  | { status: "emergency"; red_flags: string[] }
  | { status: "active"; message: AiChatMessage; urgency: Urgency; ready_for_triage: boolean; turns_left: number };

/** Error with the backend's machine-readable code (CONSENT_REQUIRED, DAILY_LIMIT, ...). */
export class AiApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  if (!API_URL) throw new AiApiError(0, "NOT_CONFIGURED", "EXPO_PUBLIC_API_URL is not set");
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AiApiError(0, "NETWORK", "Network error");
  }

  const json = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  if (!res.ok) throw new AiApiError(res.status, json.code ?? "ERROR", json.message ?? "Request failed");
  return json as T;
}

export interface AiVoiceSettings {
  /** false when the backend is older than the voice release (no /transcribe). */
  enabled: boolean;
  /** No Sarvam key on the server: the mic fills in sample answers. */
  demo: boolean;
  /** "device" = read replies with the phone's own voice (expo-speech). */
  tts: "server" | "device";
  maxSeconds: number;
}

const NO_VOICE: AiVoiceSettings = { enabled: false, demo: false, tts: "device", maxSeconds: 60 };

export async function getAiLanguages(): Promise<{ languages: AiLanguage[]; demoMode: boolean; voice: AiVoiceSettings }> {
  const result = await request<{
    languages: AiLanguage[];
    demo_mode?: boolean;
    voice?: { enabled?: boolean; demo?: boolean; tts?: "server" | "device"; max_seconds?: number };
  }>("GET", "/ai/languages");
  const voice: AiVoiceSettings = result.voice
    ? {
        enabled: result.voice.enabled === true,
        demo: result.voice.demo === true,
        tts: result.voice.tts === "server" ? "server" : "device",
        maxSeconds: result.voice.max_seconds ?? 60,
      }
    : NO_VOICE;
  return { languages: result.languages, demoMode: result.demo_mode === true, voice };
}

export function startAiSession(language: string, familyMemberId: string | null) {
  return request<{ session: { id: string }; max_turns: number; messages: AiChatMessage[] }>("POST", "/ai/session", {
    language,
    family_member_id: familyMemberId,
  });
}

export function sendAiMessage(sessionId: string, content: string) {
  return request<SendMessageResult>("POST", `/ai/session/${sessionId}/message`, { content });
}

export async function completeAiSession(sessionId: string): Promise<AiSessionResult> {
  const result = await request<{ session: AiSessionResult }>("POST", `/ai/session/${sessionId}/complete`);
  return result.session;
}

export function getAiClinics(sessionId: string, location: { lat: number; lng: number } | null) {
  const qs = location ? `?lat=${location.lat}&lng=${location.lng}` : "";
  return request<{ specialist: AiSpecialist | null; fallback_to_general: boolean; clinics: AiClinicOption[] }>(
    "GET",
    `/ai/session/${sessionId}/clinics${qs}`,
  );
}

// ---- voice (Phase B) ----

export function transcribeAudio(sessionId: string, audioBase64: string, mimeType: string, durationMs: number) {
  return request<{ text: string; language_code: string | null; demo: boolean }>("POST", `/ai/session/${sessionId}/transcribe`, {
    audio_base64: audioBase64,
    mime_type: mimeType,
    duration_ms: Math.round(durationMs),
  });
}

/** Server voice for one assistant reply; audio_base64 null = use the phone's own voice. */
export function speakText(sessionId: string, text: string) {
  return request<{ audio_base64: string | null; mime_type: string | null; language_code: string | null }>(
    "POST",
    `/ai/session/${sessionId}/speak`,
    { text },
  );
}

// ---- consent + data controls (direct to Supabase, protected by RLS) ----

async function myPatientId(): Promise<string> {
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase.from("patients").select("id").eq("profile_id", auth.user?.id ?? "").single<{ id: string }>();
  if (error || !data) throw error ?? new Error("Patient profile not found");
  return data.id;
}

export async function hasAiChatConsent(): Promise<boolean> {
  const { data, error } = await supabase.from("consents").select("id").eq("purpose", "ai_chat").is("withdrawn_at", null).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function grantAiChatConsent(): Promise<void> {
  if (await hasAiChatConsent()) return;
  const { error } = await supabase.from("consents").insert({ patient_id: await myPatientId(), purpose: "ai_chat" });
  if (error) throw error;
}

export async function withdrawAiChatConsent(): Promise<void> {
  const { error } = await supabase
    .from("consents")
    .update({ withdrawn_at: new Date().toISOString() })
    .eq("purpose", "ai_chat")
    .is("withdrawn_at", null);
  if (error) throw error;
}

/** Deletes every AI session (and its messages) of this patient. Appointments stay; their link is cleared. */
export async function deleteMyAiData(): Promise<void> {
  const { error } = await supabase.from("ai_sessions").delete().eq("patient_id", await myPatientId());
  if (error) throw error;
}

export async function attachAiSessionToAppointment(appointmentId: string, sessionId: string, share: boolean): Promise<void> {
  const { error } = await supabase.rpc("attach_ai_session", {
    p_appointment_id: appointmentId,
    p_session_id: sessionId,
    p_share: share,
  });
  if (error) throw error;
}
