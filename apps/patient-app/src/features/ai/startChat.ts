import { AiApiError, startAiSession, type AiChatMessage } from "@/lib/api/ai";

export type StartChatOutcome =
  | { kind: "started"; sessionId: string; maxTurns: number; messages: AiChatMessage[] }
  | { kind: "needs_consent" }
  | { kind: "limit_reached" }
  | { kind: "error" };

export async function startChat(languageCode: string, familyMemberId: string | null): Promise<StartChatOutcome> {
  try {
    const res = await startAiSession(languageCode, familyMemberId);
    return { kind: "started", sessionId: res.session.id, maxTurns: res.max_turns, messages: res.messages };
  } catch (err) {
    if (err instanceof AiApiError && err.code === "CONSENT_REQUIRED") return { kind: "needs_consent" };
    if (err instanceof AiApiError && err.code === "DAILY_LIMIT") return { kind: "limit_reached" };
    return { kind: "error" };
  }
}
