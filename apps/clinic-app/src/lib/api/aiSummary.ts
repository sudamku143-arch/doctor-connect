import { supabase } from "@/lib/supabase/client";

// Pre-visit summary written by the AI assistant from the patient's chat.
// RLS (0018_ai_assistant.sql) only returns a session to clinic staff when it
// is attached to an appointment at their clinic AND the patient chose to
// share it - so "no row" simply means "nothing to show".

export interface PreVisitSummary {
  sessionId: string;
  language: string;
  urgency: "emergency" | "today" | "routine" | "unknown" | null;
  specialist: string | null;
  specialistReason: string | null;
  redFlags: string[];
  chiefComplaint: string;
  duration: string;
  severity: string;
  associatedSymptoms: string[];
  currentMedicines: string[];
  allergies: string[];
  age: number | null;
  sex: string | null;
  pregnancy: boolean | null;
  createdAt: string;
}

interface SessionRow {
  id: string;
  language: string;
  urgency: PreVisitSummary["urgency"];
  specialist: string | null;
  specialist_reason: string | null;
  red_flags: string[] | null;
  summary: Record<string, unknown> | null;
  created_at: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export async function getPreVisitSummary(aiSessionId: string): Promise<PreVisitSummary | null> {
  const { data, error } = await supabase
    .from("ai_sessions")
    .select("id, language, urgency, specialist, specialist_reason, red_flags, summary, created_at")
    .eq("id", aiSessionId)
    .maybeSingle<SessionRow>();
  if (error) throw error;
  if (!data) return null;

  const s = data.summary ?? {};
  return {
    sessionId: data.id,
    language: data.language,
    urgency: data.urgency,
    specialist: data.specialist,
    specialistReason: data.specialist_reason,
    redFlags: [...new Set([...(data.red_flags ?? []), ...list(s.red_flags)])],
    chiefComplaint: str(s.chief_complaint),
    duration: str(s.duration),
    severity: str(s.severity),
    associatedSymptoms: list(s.associated_symptoms),
    currentMedicines: list(s.current_medicines),
    allergies: list(s.allergies),
    age: typeof s.age === "number" ? s.age : null,
    sex: typeof s.sex === "string" ? s.sex : null,
    pregnancy: typeof s.pregnancy === "boolean" ? s.pregnancy : null,
    createdAt: data.created_at,
  };
}

export interface AiChatLine {
  id: string;
  role: "patient" | "ai" | "system";
  content: string;
  created_at: string;
}

export async function getAiChatTranscript(aiSessionId: string): Promise<AiChatLine[]> {
  const { data, error } = await supabase
    .from("ai_messages")
    .select("id, role, content, created_at")
    .eq("session_id", aiSessionId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as AiChatLine[];
}
