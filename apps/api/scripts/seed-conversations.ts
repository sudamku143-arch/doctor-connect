// Runs 20 sample patient conversations end-to-end against a running backend
// and prints urgency / specialist per conversation, so you and 2-3 doctors
// can review the assistant's quality.
//
// Needs (in apps/api/.env or the shell):
//   API_URL                 e.g. http://localhost:4000 (or your Render URL)
//   SUPABASE_URL            same as the backend
//   SUPABASE_ANON_KEY       the public anon key (same one the apps use)
//   TEST_PATIENT_EMAIL      a TEST patient account (not a real patient)
//   TEST_PATIENT_PASSWORD
// The backend must allow >= 20 sessions/day for this run: start it with
// AI_FREE_DAILY_SESSIONS=100 (local only - don't change it on Render).
//
// Run:  pnpm --filter @doctor-connect/api seed:conversations
// Writes the full transcripts to scripts/seed-results.json for review.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

interface Conversation {
  id: string;
  language: string;
  expect: { urgency: string; specialist: string | null };
  messages: string[];
}

const here = path.dirname(fileURLToPath(import.meta.url));
const conversations = JSON.parse(readFileSync(path.join(here, "conversations.json"), "utf8")) as Conversation[];

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. See the comment at the top of scripts/seed-conversations.ts`);
    process.exit(1);
  }
  return value;
}

const API_URL = required("API_URL").replace(/\/$/, "");
const supabase = createClient(required("SUPABASE_URL"), required("SUPABASE_ANON_KEY"), { auth: { persistSession: false } });

const { data: auth, error: authError } = await supabase.auth.signInWithPassword({
  email: required("TEST_PATIENT_EMAIL"),
  password: required("TEST_PATIENT_PASSWORD"),
});
if (authError || !auth.session) {
  console.error("Login failed:", authError?.message);
  process.exit(1);
}
const token = auth.session.access_token;

// Grant AI-chat consent for the test patient (RLS lets a patient insert their own).
const { data: patient } = await supabase.from("patients").select("id").eq("profile_id", auth.user.id).single<{ id: string }>();
if (!patient) {
  console.error("This account has no patients row - use a patient account.");
  process.exit(1);
}
const { data: existing } = await supabase.from("consents").select("id").eq("patient_id", patient.id).eq("purpose", "ai_chat").is("withdrawn_at", null);
if (!existing || existing.length === 0) {
  const { error } = await supabase.from("consents").insert({ patient_id: patient.id, purpose: "ai_chat" });
  if (error) {
    console.error("Could not record consent:", error.message);
    process.exit(1);
  }
}

async function api<T>(method: string, route: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API_URL}${route}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as T };
}

interface Row {
  id: string;
  lang: string;
  expected: string;
  got: string;
  match: string;
  red_flags: string;
}

const rows: Row[] = [];
const transcripts: unknown[] = [];

for (const convo of conversations) {
  const transcript: { role: string; content: string }[] = [];
  const start = await api<{ session?: { id: string }; messages?: { role: string; content: string }[]; code?: string }>("POST", "/ai/session", {
    language: convo.language,
  });
  if (start.status !== 200 || !start.data.session) {
    console.error(`${convo.id}: could not start session (${start.status} ${start.data.code ?? ""})`);
    if (start.data.code === "DAILY_LIMIT") console.error("Restart the backend with AI_FREE_DAILY_SESSIONS=100 for this script.");
    process.exit(1);
  }
  const sessionId = start.data.session.id;
  transcript.push(...(start.data.messages ?? []));

  let emergency = false;
  for (const text of convo.messages) {
    transcript.push({ role: "patient", content: text });
    const res = await api<{ status?: string; message?: { content: string }; red_flags?: string[]; ready_for_triage?: boolean; code?: string }>(
      "POST",
      `/ai/session/${sessionId}/message`,
      { content: text },
    );
    if (res.data.status === "emergency") {
      emergency = true;
      transcript.push({ role: "system", content: `EMERGENCY: ${(res.data.red_flags ?? []).join(", ")}` });
      break;
    }
    if (res.status !== 200) {
      transcript.push({ role: "system", content: `ERROR ${res.status} ${res.data.code ?? ""}` });
      break;
    }
    transcript.push({ role: "ai", content: res.data.message?.content ?? "" });
    if (res.data.ready_for_triage) break;
  }

  const done = await api<{ session?: { urgency: string | null; specialist: { code: string } | null; red_flags: string[]; summary: unknown; specialist_reason: string | null } }>(
    "POST",
    `/ai/session/${sessionId}/complete`,
  );
  const s = done.data.session;
  const urgency = s?.urgency ?? (emergency ? "emergency" : "?");
  const specialist = s?.specialist?.code ?? null;
  const urgencyOk = urgency === convo.expect.urgency;
  const specialistOk = convo.expect.specialist === null || specialist === convo.expect.specialist;

  rows.push({
    id: convo.id,
    lang: convo.language,
    expected: `${convo.expect.urgency} / ${convo.expect.specialist ?? "-"}`,
    got: `${urgency} / ${specialist ?? "-"}`,
    match: urgencyOk && specialistOk ? "OK" : urgencyOk || specialistOk ? "PARTIAL" : "DIFF",
    red_flags: (s?.red_flags ?? []).join(","),
  });
  transcripts.push({ ...convo, sessionId, result: s, transcript });
  process.stdout.write(".");
}

console.log("\n");
console.table(rows);
const ok = rows.filter((r) => r.match === "OK").length;
console.log(`${ok}/${rows.length} matched the expected urgency + specialist.`);
console.log("Expected values are a starting guess - a doctor's review decides what is actually right.");
writeFileSync(path.join(here, "seed-results.json"), JSON.stringify(transcripts, null, 2));
console.log("Full transcripts: apps/api/scripts/seed-results.json");
