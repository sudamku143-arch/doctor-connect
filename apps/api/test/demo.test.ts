import { describe, expect, it } from "vitest";
import { buildSystemPrompt, runAssistantTurn } from "../src/ai/assistant.js";
import { getLanguagePack } from "../src/languagePacks.js";
import { DemoLlmProvider } from "../src/providers/demo.js";
import { findMedicineViolations } from "../src/safety/medicineGuard.js";

const codes = ["general-physician", "dermatologist", "dentist", "ent-specialist", "orthopedic", "gastroenterologist"];
const llm = new DemoLlmProvider();

async function turn(lang: string, patientMessages: string[], finalTriage = false) {
  const pack = getLanguagePack(lang)!;
  const history = patientMessages.flatMap((m, i) => [
    { role: "user" as const, content: m },
    ...(i < patientMessages.length - 1 ? [{ role: "assistant" as const, content: "ok" }] : []),
  ]);
  return runAssistantTurn(llm, { pack, specialtyCodes: codes, maxTurns: 12, turnsUsed: patientMessages.length, finalTriage }, history, null);
}

describe("demo provider", () => {
  it("asks the next scripted question and passes validation", async () => {
    const r = await turn("hinglish", ["2 din se pet dard hai"]);
    expect(r.usedFallback).toBe(false);
    expect(r.output.ready_for_triage).toBe(false);
    expect(r.output.next_question).toContain("kab se");
  });

  it("becomes ready after 5 answers and picks a specialist from keywords", async () => {
    const r = await turn("hinglish", ["skin pe khujli aur daane", "1 hafta", "8", "nahi", "koi nahi"]);
    expect(r.output.ready_for_triage).toBe(true);
    expect(r.output.specialist_code).toBe("dermatologist");
    expect(r.output.urgency).toBe("today");
  });

  it("final triage defaults to general physician in every language, with clean text", async () => {
    for (const lang of ["or", "hi", "hinglish", "en"]) {
      const r = await turn(lang, ["thakan"], true);
      expect(r.usedFallback).toBe(false);
      expect(r.output.specialist_code).toBe("general-physician");
      expect(findMedicineViolations(r.output.reply)).toEqual([]);
    }
  });

  it("reads the language from the real system prompt", () => {
    const sys = buildSystemPrompt({ pack: getLanguagePack("or")!, specialtyCodes: codes, maxTurns: 12, turnsUsed: 1, finalTriage: false });
    expect(sys).toMatch(/- Language: Odia/);
  });
});
