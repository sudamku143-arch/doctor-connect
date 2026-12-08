import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { runAssistantTurn, PROMPT_VERSION, type PromptContext } from "../ai/assistant.js";
import { EMPTY_SUMMARY, SummarySchema, type TriageSummary, type TurnOutput } from "../ai/schema.js";
import { logUsage, sttCostUsd, ttsCostUsd } from "../ai/usage.js";
import { requirePatient, type AuthedPatient } from "../auth.js";
import { findNearbyClinics } from "../clinics.js";
import { getEnv } from "../env.js";
import { getLanguagePack, loadLanguagePacks, publicLanguageList } from "../languagePacks.js";
import type { LlmMessage, LlmProvider, SttProvider, TtsProvider } from "../providers/types.js";
import { maskPII } from "../safety/mask.js";
import { createRedFlagDetector, type RedFlagDetector } from "../safety/redFlags.js";
import { getSupabaseAdmin, nowInIst } from "../supabase.js";

export interface AiRouteDeps {
  llm: LlmProvider;
  stt: SttProvider;
  /** null = no server voice (demo): the app reads replies with the phone's own voice. */
  tts: TtsProvider | null;
}

interface SessionRow {
  id: string;
  patient_id: string;
  family_member_id: string | null;
  language: string;
  status: "active" | "completed" | "emergency";
  urgency: string | null;
  specialist: string | null;
  specialist_reason: string | null;
  red_flags: string[];
  summary: TriageSummary | Record<string, never>;
  turn_count: number;
  created_at: string;
  completed_at: string | null;
}

interface MessageRow {
  role: "patient" | "ai" | "system";
  content: string;
  created_at: string;
}

const StartBody = z.object({
  language: z.string().min(2).max(20),
  family_member_id: z.string().uuid().nullable().optional(),
});
const MessageBody = z.object({ content: z.string().trim().min(1).max(1000) });
const IdParams = z.object({ id: z.string().uuid() });
// expo-audio records AAC (m4a) on iOS and Android; web records webm.
const AUDIO_MIME = /^audio\/(mp4|m4a|x-m4a|aac|mpeg|mp3|wav|x-wav|webm|ogg|3gpp|amr)$/;
const TranscribeBody = z.object({
  audio_base64: z.string().min(100).max(3_000_000),
  mime_type: z.string().regex(AUDIO_MIME),
  duration_ms: z.number().int().min(0).max(10 * 60_000),
});
const SpeakBody = z.object({ text: z.string().trim().min(1).max(2500) });
const ClinicsQuery = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

// ---------- small caches (refresh every few minutes) ----------

const CACHE_MS = 5 * 60_000;
let specialtyCache: { at: number; rows: { slug: string; name: string; name_hi: string | null; name_or: string | null }[] } | null = null;
async function getSpecialties() {
  if (specialtyCache && Date.now() - specialtyCache.at < CACHE_MS) return specialtyCache.rows;
  const { data, error } = await getSupabaseAdmin().from("specialties").select("slug, name, name_hi, name_or").order("name");
  if (error) throw error;
  specialtyCache = { at: Date.now(), rows: data ?? [] };
  return specialtyCache.rows;
}

let detectorCache: { at: number; detector: RedFlagDetector } | null = null;
async function getDetector(): Promise<RedFlagDetector> {
  if (detectorCache && Date.now() - detectorCache.at < CACHE_MS) return detectorCache.detector;
  const { data } = await getSupabaseAdmin().from("emergency_keywords").select("language, phrase");
  // If the table can't be read we still have every built-in rule from the language packs.
  const detector = createRedFlagDetector(loadLanguagePacks().values(), (data ?? []) as { language: string; phrase: string }[]);
  detectorCache = { at: Date.now(), detector };
  return detector;
}

// ---------- helpers ----------

function sendError(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ code, message });
}

async function loadOwnSession(patient: AuthedPatient, sessionId: string): Promise<SessionRow | null> {
  const { data } = await getSupabaseAdmin()
    .from("ai_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("patient_id", patient.patientId)
    .maybeSingle<SessionRow>();
  return data;
}

async function loadMessages(sessionId: string): Promise<MessageRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("ai_messages")
    .select("role, content, created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as MessageRow[];
}

async function knownNames(patient: AuthedPatient, familyMemberId: string | null): Promise<string[]> {
  const names = [patient.fullName ?? ""];
  if (familyMemberId) {
    const { data } = await getSupabaseAdmin().from("family_members").select("name").eq("id", familyMemberId).maybeSingle<{ name: string }>();
    if (data?.name) names.push(data.name);
  }
  return names;
}

/** Our stored chat -> provider messages. Masks PII; drops the canned greeting (must start with a user turn). */
function toLlmHistory(messages: MessageRow[], names: string[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    const role = m.role === "patient" ? "user" : "assistant";
    if (out.length === 0 && role === "assistant") continue;
    out.push({ role, content: role === "user" ? maskPII(m.content, { knownNames: names }) : m.content });
  }
  return out;
}

function aiMessageText(output: TurnOutput): string {
  return output.next_question ? `${output.reply}\n\n${output.next_question}` : output.reply;
}

function summaryOf(session: SessionRow): TriageSummary {
  const parsed = SummarySchema.safeParse(session.summary);
  return parsed.success ? parsed.data : EMPTY_SUMMARY;
}

async function markEmergency(session: SessionRow, redFlags: string[], summary: TriageSummary | null, source: "rules" | "ai") {
  const flags = [...new Set([...(session.red_flags ?? []), ...redFlags])];
  const supabase = getSupabaseAdmin();
  await supabase
    .from("ai_sessions")
    .update({
      status: "emergency",
      urgency: "emergency",
      red_flags: flags,
      summary: summary ? { ...summary, red_flags: [...new Set([...summary.red_flags, ...flags])] } : { ...summaryOf(session), red_flags: flags },
      completed_at: new Date().toISOString(),
    })
    .eq("id", session.id);
  await supabase
    .from("ai_messages")
    .insert({ session_id: session.id, role: "system", content: `EMERGENCY (${source}): ${flags.join(", ")}` });
  return { status: "emergency" as const, red_flags: flags };
}

async function recordAttempts(
  deps: AiRouteDeps,
  session: SessionRow,
  attempts: Awaited<ReturnType<typeof runAssistantTurn>>["attempts"],
  kind: "turn" | "complete",
) {
  await Promise.all(
    attempts.map((a, i) =>
      logUsage({
        sessionId: session.id,
        patientId: session.patient_id,
        provider: deps.llm.name,
        model: deps.llm.model,
        kind: i === 0 ? kind : "retry",
        usage: a.usage,
      }),
    ),
  );
}

async function specialistInfo(slug: string | null) {
  if (!slug) return null;
  const row = (await getSpecialties()).find((s) => s.slug === slug);
  return row ? { code: row.slug, name_en: row.name, name_hi: row.name_hi, name_or: row.name_or } : null;
}

async function sessionResult(session: SessionRow) {
  return {
    id: session.id,
    status: session.status,
    language: session.language,
    urgency: session.urgency,
    red_flags: session.red_flags,
    specialist: await specialistInfo(session.specialist),
    specialist_reason: session.specialist_reason,
    summary: summaryOf(session),
    turn_count: session.turn_count,
  };
}

// ---------- routes ----------

export async function aiRoutes(app: FastifyInstance, deps: AiRouteDeps) {
  const env = getEnv();
  const authed = { onRequest: requirePatient, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/ai/languages", async () => ({
    languages: publicLanguageList(),
    disclaimer_required: true,
    demo_mode: deps.llm.name === "demo",
    voice: {
      enabled: true,
      demo: deps.stt.name === "demo",
      // "device" = the app reads replies aloud with the phone's own voice (expo-speech).
      tts: deps.tts ? "server" : "device",
      max_seconds: env.VOICE_MAX_SECONDS,
    },
  }));

  app.post("/ai/session", authed, async (request: FastifyRequest, reply) => {
    const patient = request.patient!;
    const body = StartBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, "BAD_REQUEST", "language is required");
    const pack = getLanguagePack(body.data.language);
    if (!pack) return sendError(reply, 400, "UNSUPPORTED_LANGUAGE", "Language not supported");

    const supabase = getSupabaseAdmin();

    const { data: consent } = await supabase
      .from("consents")
      .select("id")
      .eq("patient_id", patient.patientId)
      .eq("purpose", "ai_chat")
      .is("withdrawn_at", null)
      .maybeSingle();
    if (!consent) return sendError(reply, 403, "CONSENT_REQUIRED", "AI chat consent is required");

    const familyMemberId = body.data.family_member_id ?? null;
    if (familyMemberId) {
      const { data: member } = await supabase
        .from("family_members")
        .select("id")
        .eq("id", familyMemberId)
        .eq("patient_id", patient.patientId)
        .maybeSingle();
      if (!member) return sendError(reply, 400, "BAD_FAMILY_MEMBER", "Family member not found");
    }

    // Free tier: N sessions per IST calendar day. (Phase D: Care+ plans lift this.)
    const { count } = await supabase
      .from("ai_sessions")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patient.patientId)
      .gte("created_at", nowInIst().startOfDayUtc);
    if ((count ?? 0) >= env.AI_FREE_DAILY_SESSIONS) {
      return sendError(reply, 429, "DAILY_LIMIT", "Daily free AI sessions used up");
    }

    const { data: session, error } = await supabase
      .from("ai_sessions")
      .insert({ patient_id: patient.patientId, family_member_id: familyMemberId, language: pack.code, prompt_version: PROMPT_VERSION })
      .select("*")
      .single<SessionRow>();
    if (error || !session) throw error ?? new Error("session insert failed");

    await supabase.from("ai_messages").insert({ session_id: session.id, role: "ai", content: pack.greeting });

    return {
      session: { id: session.id, status: session.status, language: session.language },
      max_turns: env.AI_MAX_TURNS,
      messages: [{ role: "ai", content: pack.greeting }],
    };
  });

  app.post("/ai/session/:id/message", authed, async (request, reply) => {
    const patient = request.patient!;
    const params = IdParams.safeParse(request.params);
    const body = MessageBody.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "BAD_REQUEST", "Message must be 1-1000 characters");

    const session = await loadOwnSession(patient, params.data.id);
    if (!session) return sendError(reply, 404, "NOT_FOUND", "Session not found");
    if (session.status === "emergency") return { status: "emergency", red_flags: session.red_flags };
    if (session.status !== "active") return sendError(reply, 409, "SESSION_CLOSED", "This chat is finished");
    if (session.turn_count >= env.AI_MAX_TURNS) return sendError(reply, 409, "TURN_LIMIT", "Question limit reached, see your result");

    const pack = getLanguagePack(session.language) ?? getLanguagePack("en")!;
    const supabase = getSupabaseAdmin();
    const content = body.data.content;

    await supabase.from("ai_messages").insert({ session_id: session.id, role: "patient", content });

    // 1) Rule-based red flags, before the LLM ever sees the message.
    const hits = (await getDetector()).detect(content);
    if (hits.length > 0) {
      return markEmergency(
        session,
        hits.map((h) => h.ruleId),
        null,
        "rules",
      );
    }

    // 2) LLM turn (masked history).
    const names = await knownNames(patient, session.family_member_id);
    const history = toLlmHistory(await loadMessages(session.id), names);
    const ctx: PromptContext = {
      pack,
      specialtyCodes: (await getSpecialties()).map((s) => s.slug),
      maxTurns: env.AI_MAX_TURNS,
      turnsUsed: session.turn_count + 1,
      finalTriage: false,
    };

    let result: Awaited<ReturnType<typeof runAssistantTurn>>;
    try {
      result = await runAssistantTurn(deps.llm, ctx, history, summaryOf(session));
    } catch (err) {
      request.log.error({ err }, "LLM call failed");
      return sendError(reply, 502, "AI_UNAVAILABLE", "AI assistant is unavailable right now");
    }
    await recordAttempts(deps, session, result.attempts, "turn");
    const output = result.output;

    // 3) The LLM's own red_flags field is enough on its own.
    if (output.red_flags.length > 0 || output.urgency === "emergency") {
      return markEmergency(session, output.red_flags.length ? output.red_flags : ["ai_emergency"], output.summary, "ai");
    }

    const turnCount = session.turn_count + 1;
    const ready = output.ready_for_triage || turnCount >= env.AI_MAX_TURNS;
    const text = aiMessageText(output);
    await supabase.from("ai_messages").insert({ session_id: session.id, role: "ai", content: text });
    await supabase
      .from("ai_sessions")
      .update({
        turn_count: turnCount,
        urgency: output.urgency,
        specialist: output.specialist_code ?? session.specialist,
        specialist_reason: output.specialist_reason || session.specialist_reason,
        summary: result.usedFallback ? session.summary : output.summary,
      })
      .eq("id", session.id);

    return {
      status: "active",
      message: { role: "ai", content: text },
      urgency: output.urgency,
      ready_for_triage: ready,
      turns_left: Math.max(0, env.AI_MAX_TURNS - turnCount),
    };
  });

  app.post("/ai/session/:id/complete", authed, async (request, reply) => {
    const patient = request.patient!;
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "BAD_REQUEST", "Bad session id");

    const session = await loadOwnSession(patient, params.data.id);
    if (!session) return sendError(reply, 404, "NOT_FOUND", "Session not found");
    if (session.status !== "active") return { session: await sessionResult(session) }; // idempotent

    const messages = await loadMessages(session.id);
    if (!messages.some((m) => m.role === "patient")) {
      return sendError(reply, 400, "NOTHING_TO_TRIAGE", "Tell the assistant about your problem first");
    }

    const pack = getLanguagePack(session.language) ?? getLanguagePack("en")!;
    const names = await knownNames(patient, session.family_member_id);
    const ctx: PromptContext = {
      pack,
      specialtyCodes: (await getSpecialties()).map((s) => s.slug),
      maxTurns: env.AI_MAX_TURNS,
      turnsUsed: session.turn_count,
      finalTriage: true,
    };

    let result: Awaited<ReturnType<typeof runAssistantTurn>>;
    try {
      result = await runAssistantTurn(deps.llm, ctx, toLlmHistory(messages, names), summaryOf(session));
    } catch (err) {
      request.log.error({ err }, "LLM call failed");
      return sendError(reply, 502, "AI_UNAVAILABLE", "AI assistant is unavailable right now");
    }
    await recordAttempts(deps, session, result.attempts, "complete");
    const output = result.output;

    if (output.red_flags.length > 0 || output.urgency === "emergency") {
      await markEmergency(session, output.red_flags.length ? output.red_flags : ["ai_emergency"], output.summary, "ai");
      const updated = await loadOwnSession(patient, session.id);
      return { session: await sessionResult(updated!) };
    }

    const specialist = output.specialist_code ?? session.specialist ?? "general-physician";
    const { data: updated, error } = await getSupabaseAdmin()
      .from("ai_sessions")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        urgency: output.urgency,
        specialist,
        specialist_reason: output.specialist_reason || session.specialist_reason || "",
        summary: result.usedFallback ? summaryOf(session) : output.summary,
      })
      .eq("id", session.id)
      .select("*")
      .single<SessionRow>();
    if (error || !updated) throw error ?? new Error("session update failed");
    await getSupabaseAdmin().from("ai_messages").insert({ session_id: session.id, role: "ai", content: output.reply });

    return { session: await sessionResult(updated) };
  });

  app.get("/ai/session/:id/clinics", authed, async (request, reply) => {
    const patient = request.patient!;
    const params = IdParams.safeParse(request.params);
    const query = ClinicsQuery.safeParse(request.query);
    if (!params.success || !query.success) return sendError(reply, 400, "BAD_REQUEST", "Bad request");

    const session = await loadOwnSession(patient, params.data.id);
    if (!session) return sendError(reply, 404, "NOT_FOUND", "Session not found");

    const location = query.data.lat != null && query.data.lng != null ? { lat: query.data.lat, lng: query.data.lng } : null;
    const wanted = session.specialist ?? "general-physician";
    let clinics = await findNearbyClinics(wanted, location);
    let usedSpecialist = wanted;
    if (clinics.length === 0 && wanted !== "general-physician") {
      clinics = await findNearbyClinics("general-physician", location);
      usedSpecialist = "general-physician";
    }

    return {
      specialist: await specialistInfo(usedSpecialist),
      fallback_to_general: usedSpecialist !== wanted,
      clinics,
    };
  });

  // ---------- voice (Phase B) ----------
  // Speech is only a way to type and to listen: the transcript goes back to the
  // app, the patient checks it, and it is sent through /message like typed text,
  // so the red-flag rules and every other safety check run on it unchanged.

  const voiceLimit = { onRequest: requirePatient, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.post("/ai/session/:id/transcribe", { ...voiceLimit, bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    const patient = request.patient!;
    const params = IdParams.safeParse(request.params);
    const body = TranscribeBody.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "BAD_AUDIO", "Audio missing or in an unsupported format");
    if (body.data.duration_ms > (env.VOICE_MAX_SECONDS + 2) * 1000) {
      return sendError(reply, 400, "AUDIO_TOO_LONG", `Please keep it under ${env.VOICE_MAX_SECONDS} seconds`);
    }

    const session = await loadOwnSession(patient, params.data.id);
    if (!session) return sendError(reply, 404, "NOT_FOUND", "Session not found");
    if (session.status !== "active") return sendError(reply, 409, "SESSION_CLOSED", "This chat is finished");

    const audio = Buffer.from(body.data.audio_base64, "base64");
    if (audio.length < 500) return sendError(reply, 400, "AUDIO_EMPTY", "No audio recorded");

    const pack = getLanguagePack(session.language) ?? getLanguagePack("en")!;
    const patientTurns = (await loadMessages(session.id)).filter((m) => m.role === "patient").length;

    let result: Awaited<ReturnType<SttProvider["transcribe"]>>;
    try {
      result = await deps.stt.transcribe({
        audio,
        mimeType: body.data.mime_type,
        languageCode: pack.stt_code ?? null,
        chatLanguage: pack.code,
        patientTurns,
      });
    } catch (err) {
      request.log.error({ err }, "STT call failed");
      return sendError(reply, 502, "VOICE_UNAVAILABLE", "Voice input is unavailable right now, please type");
    }

    await logUsage({
      sessionId: session.id,
      patientId: session.patient_id,
      provider: deps.stt.name,
      model: deps.stt.model,
      kind: "stt",
      usage: { inputTokens: 0, outputTokens: 0 },
      costUsd: deps.stt.name === "demo" ? 0 : sttCostUsd(body.data.duration_ms),
    });

    if (!result.text) return sendError(reply, 422, "NO_SPEECH", "Could not hear anything, please try again");
    return { text: result.text.slice(0, 1000), language_code: result.languageCode, demo: deps.stt.name === "demo" };
  });

  app.post("/ai/session/:id/speak", voiceLimit, async (request, reply) => {
    const patient = request.patient!;
    const params = IdParams.safeParse(request.params);
    const body = SpeakBody.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 400, "BAD_REQUEST", "Bad request");

    const session = await loadOwnSession(patient, params.data.id);
    if (!session) return sendError(reply, 404, "NOT_FOUND", "Session not found");

    const pack = getLanguagePack(session.language) ?? getLanguagePack("en")!;
    if (!deps.tts || !pack.tts_code) return { audio_base64: null, mime_type: null, language_code: pack.tts_code ?? null };

    // Only the assistant's own replies in this chat can be spoken, so the
    // endpoint can't be used as a free general-purpose TTS service.
    const text = body.data.text;
    const isOwnReply = (await loadMessages(session.id)).some((m) => m.role === "ai" && m.content.trim() === text);
    if (!isOwnReply) return sendError(reply, 403, "NOT_A_REPLY", "Only assistant replies can be read aloud");

    let audio: Awaited<ReturnType<TtsProvider["synthesize"]>>;
    try {
      audio = await deps.tts.synthesize(text, pack.tts_code);
    } catch (err) {
      request.log.error({ err }, "TTS call failed");
      // The app falls back to the phone's own voice.
      return { audio_base64: null, mime_type: null, language_code: pack.tts_code };
    }

    await logUsage({
      sessionId: session.id,
      patientId: session.patient_id,
      provider: deps.tts.name,
      model: deps.tts.model,
      kind: "tts",
      usage: { inputTokens: 0, outputTokens: 0 },
      costUsd: audio ? ttsCostUsd(text.length) : 0,
    });

    return audio
      ? { audio_base64: audio.audio.toString("base64"), mime_type: audio.mimeType, language_code: pack.tts_code }
      : { audio_base64: null, mime_type: null, language_code: pack.tts_code };
  });
}
