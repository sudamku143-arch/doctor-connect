import type { FastifyReply, FastifyRequest } from "fastify";
import { getSupabaseAdmin } from "./supabase.js";

export interface AuthedPatient {
  userId: string;
  patientId: string;
  fullName: string | null;
}

declare module "fastify" {
  interface FastifyRequest {
    patient?: AuthedPatient;
  }
}

/**
 * The apps send the user's Supabase access token as "Authorization: Bearer <jwt>".
 * We verify it with Supabase and resolve the patients row. Only patients can use /ai.
 */
export async function requirePatient(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    await reply.code(401).send({ code: "UNAUTHENTICATED", message: "Sign in required" });
    return;
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    await reply.code(401).send({ code: "UNAUTHENTICATED", message: "Session expired, sign in again" });
    return;
  }

  const { data: patient } = await supabase
    .from("patients")
    .select("id, profile:profiles(full_name)")
    .eq("profile_id", data.user.id)
    .maybeSingle<{ id: string; profile: { full_name: string | null } | null }>();
  if (!patient) {
    await reply.code(403).send({ code: "NOT_A_PATIENT", message: "Only patient accounts can use the AI assistant" });
    return;
  }

  request.patient = { userId: data.user.id, patientId: patient.id, fullName: patient.profile?.full_name ?? null };
}
