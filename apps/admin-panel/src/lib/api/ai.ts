import { createClient } from "@/lib/supabase/server";

export interface AdminAiSession {
  id: string;
  language: string;
  status: "active" | "completed" | "emergency";
  urgency: string | null;
  specialist: string | null;
  specialist_reason: string | null;
  red_flags: string[];
  summary: Record<string, unknown>;
  turn_count: number;
  shared_at: string | null;
  created_at: string;
  completed_at: string | null;
  patient: { profile: { full_name: string | null } | null } | null;
}

const SESSION_SELECT =
  "id, language, status, urgency, specialist, specialist_reason, red_flags, summary, turn_count, shared_at, created_at, completed_at, patient:patients(profile:profiles(full_name))";

export async function listAiSessions(filters: {
  urgency?: string;
  language?: string;
  date?: string;
  emergencyOnly?: boolean;
}): Promise<AdminAiSession[]> {
  const supabase = await createClient();
  let query = supabase.from("ai_sessions").select(SESSION_SELECT).order("created_at", { ascending: false }).limit(200);
  if (filters.urgency) query = query.eq("urgency", filters.urgency);
  if (filters.language) query = query.eq("language", filters.language);
  if (filters.emergencyOnly) query = query.eq("status", "emergency");
  if (filters.date) {
    // The date picker is an IST calendar day.
    const start = new Date(`${filters.date}T00:00:00+05:30`).toISOString();
    const end = new Date(`${filters.date}T23:59:59.999+05:30`).toISOString();
    query = query.gte("created_at", start).lte("created_at", end);
  }
  const { data, error } = await query.returns<AdminAiSession[]>();
  if (error) throw error;
  return data ?? [];
}

export async function getAiSession(id: string) {
  const supabase = await createClient();
  const [{ data: session, error }, { data: messages, error: messagesError }, { data: usage }] = await Promise.all([
    supabase.from("ai_sessions").select(SESSION_SELECT).eq("id", id).maybeSingle<AdminAiSession>(),
    supabase.from("ai_messages").select("id, role, content, created_at").eq("session_id", id).order("created_at"),
    supabase.from("ai_usage").select("input_tokens, output_tokens, cost_usd").eq("session_id", id),
  ]);
  if (error) throw error;
  if (messagesError) throw messagesError;
  const totals = (usage ?? []).reduce(
    (acc, u) => ({
      calls: acc.calls + 1,
      input: acc.input + Number(u.input_tokens),
      output: acc.output + Number(u.output_tokens),
      cost: acc.cost + Number(u.cost_usd),
    }),
    { calls: 0, input: 0, output: 0, cost: 0 },
  );
  return {
    session,
    messages: (messages ?? []) as { id: string; role: string; content: string; created_at: string }[],
    totals,
  };
}

export interface DailyUsage {
  day: string;
  calls: number;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Last `days` IST days of LLM usage, newest first. Aggregated here (fine at current volume). */
export async function getDailyAiUsage(days = 30): Promise<DailyUsage[]> {
  const supabase = await createClient();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("ai_usage")
    .select("session_id, input_tokens, output_tokens, cost_usd, created_at")
    .gte("created_at", since)
    .limit(50_000);
  if (error) throw error;

  const byDay = new Map<string, DailyUsage & { sessionIds: Set<string> }>();
  for (const row of data ?? []) {
    const day = new Date(new Date(row.created_at).getTime() + 330 * 60_000).toISOString().slice(0, 10);
    const entry = byDay.get(day) ?? { day, calls: 0, sessions: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, sessionIds: new Set() };
    entry.calls += 1;
    entry.inputTokens += Number(row.input_tokens);
    entry.outputTokens += Number(row.output_tokens);
    entry.costUsd += Number(row.cost_usd);
    if (row.session_id) entry.sessionIds.add(row.session_id);
    byDay.set(day, entry);
  }
  return [...byDay.values()]
    .map(({ sessionIds, ...rest }) => ({ ...rest, sessions: sessionIds.size }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

export function urgencyTone(urgency: string | null) {
  if (urgency === "emergency") return "danger" as const;
  if (urgency === "today") return "warning" as const;
  if (urgency === "routine") return "success" as const;
  return "neutral" as const;
}

