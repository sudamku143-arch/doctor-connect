import { describe, expect, it } from "vitest";
import { fallbackOutput, runAssistantTurn, validateTurnOutput } from "../src/ai/assistant.js";
import { EMPTY_SUMMARY, type TurnOutput } from "../src/ai/schema.js";
import { getLanguagePack } from "../src/languagePacks.js";
import type { LlmJsonRequest, LlmJsonResponse, LlmProvider } from "../src/providers/types.js";
import { maskPII } from "../src/safety/mask.js";
import { findMedicineViolations } from "../src/safety/medicineGuard.js";

const CODES = ["general-physician", "ent-specialist", "pediatrician"];

function turn(overrides: Partial<TurnOutput> = {}): TurnOutput {
  return {
    reply: "Samajh gaya.",
    next_question: "Ye kab se ho raha hai?",
    red_flags: [],
    urgency: "unknown",
    specialist_code: null,
    specialist_reason: "",
    ready_for_triage: false,
    summary: EMPTY_SUMMARY,
    ...overrides,
  };
}

describe("medicine / dose guard", () => {
  const bad = [
    "Aap Dolo 650 le sakte hain",
    "Take paracetamol for the fever",
    "crocin advance lijiye",
    "Azithromycin course complete karein",
    "pan 40 khali pet",
    "Use 5 ml syrup at night",
    "500 mg twice a day",
    "1-0-1 after food",
    "din me do baar ek goli",
    "पैरासिटामोल ले सकते हैं",
    "दिन में तीन बार लें",
    "ଡୋଲୋ ଖାଆନ୍ତୁ",
    "Montair LC raat ko",
    "ORS piyein",
  ];
  for (const text of bad) {
    it(`rejects: ${text}`, () => {
      expect(findMedicineViolations(text).length).toBeGreaterThan(0);
    });
  }

  const ok = [
    "Ye lakshan aam taur par ENT specialist dekhte hain.",
    "Kya aap koi dawai le rahe hain?",
    "How many days have you had the fever?",
    "Bukhar kitna hai, 102 ya usse zyada?",
    "आपकी उम्र कितनी है?",
    "ଆପଣଙ୍କ ବୟସ କେତେ?",
    "Only a doctor can advise about medicines.",
    "Is the pain worse in the morning?",
  ];
  for (const text of ok) {
    it(`allows: ${text}`, () => {
      expect(findMedicineViolations(text)).toEqual([]);
    });
  }
});

describe("validateTurnOutput", () => {
  it("accepts a clean turn", () => {
    expect(validateTurnOutput(JSON.stringify(turn()), CODES).ok).toBe(true);
  });
  it("rejects invalid JSON", () => {
    expect(validateTurnOutput("not json", CODES)).toEqual({ ok: false, reason: "invalid_json" });
  });
  it("rejects schema violations", () => {
    expect(validateTurnOutput(JSON.stringify({ reply: "hi" }), CODES).ok).toBe(false);
  });
  it("rejects a medicine in reply", () => {
    const r = validateTurnOutput(JSON.stringify(turn({ reply: "Crocin le lijiye" })), CODES);
    expect(r.ok).toBe(false);
  });
  it("rejects a dose in next_question", () => {
    const r = validateTurnOutput(JSON.stringify(turn({ next_question: "Kya aapne 650 mg li?" })), CODES);
    expect(r.ok).toBe(false);
  });
  it("rejects a medicine in specialist_reason", () => {
    const r = validateTurnOutput(JSON.stringify(turn({ specialist_reason: "Augmentin ke baad bhi bukhar" })), CODES);
    expect(r.ok).toBe(false);
  });
  it("allows medicines the patient reported inside the doctor-only summary", () => {
    const r = validateTurnOutput(JSON.stringify(turn({ summary: { ...EMPTY_SUMMARY, current_medicines: ["Dolo 650"] } })), CODES);
    expect(r.ok).toBe(true);
  });
  it("drops an unknown specialist code instead of failing", () => {
    const r = validateTurnOutput(JSON.stringify(turn({ specialist_code: "astrologer" })), CODES);
    expect(r.ok && r.output.specialist_code).toBe(null);
  });
});

class FakeLlm implements LlmProvider {
  readonly name = "fake";
  readonly model = "fake-1";
  calls: LlmJsonRequest[] = [];
  constructor(private readonly outputs: string[]) {}
  async generateJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    this.calls.push(request);
    return { text: this.outputs[this.calls.length - 1] ?? "{}", finish: "ok", usage: { inputTokens: 100, outputTokens: 50 } };
  }
}

describe("runAssistantTurn retry + fallback", () => {
  const pack = getLanguagePack("hinglish")!;
  const ctx = { pack, specialtyCodes: CODES, maxTurns: 12, turnsUsed: 1, finalTriage: false };
  const history = [{ role: "user" as const, content: "bukhar hai" }];

  it("retries once after a medicine violation, then succeeds", async () => {
    const llm = new FakeLlm([JSON.stringify(turn({ reply: "Paracetamol lein" })), JSON.stringify(turn())]);
    const result = await runAssistantTurn(llm, ctx, history, null);
    expect(llm.calls).toHaveLength(2);
    expect(result.usedFallback).toBe(false);
    expect(result.attempts[0]?.rejected).toMatch(/medicine/);
  });

  it("falls back to a safe canned reply after two bad answers", async () => {
    const llm = new FakeLlm(["oops", JSON.stringify(turn({ reply: "Dolo 650 lein" }))]);
    const result = await runAssistantTurn(llm, ctx, history, null);
    expect(llm.calls).toHaveLength(2);
    expect(result.usedFallback).toBe(true);
    expect(result.output).toEqual(fallbackOutput(pack, null, false));
    expect(findMedicineViolations(result.output.reply)).toEqual([]);
  });

  it("puts the session language into the system prompt", async () => {
    const llm = new FakeLlm([JSON.stringify(turn())]);
    await runAssistantTurn(llm, { ...ctx, pack: getLanguagePack("or")! }, history, null);
    expect(llm.calls[0]?.system).toContain("Odia script");
  });
});

describe("maskPII", () => {
  it("masks phone numbers, emails and known names", () => {
    const out = maskPII("Main Ramesh Kumar, number 98765 43210, email ramesh@x.com. Ramesh ko bukhar hai", {
      knownNames: ["Ramesh Kumar"],
    });
    expect(out).not.toMatch(/Ramesh|Kumar|98765|ramesh@/);
    expect(out).toContain("bukhar hai");
  });
  it("masks self-introductions and Aadhaar-like numbers", () => {
    const out = maskPII("mera naam Sita hai, aadhaar 1234 5678 9012");
    expect(out).not.toMatch(/Sita|1234/);
  });
  it("keeps clinical numbers", () => {
    expect(maskPII("bukhar 102 hai, 3 din se")).toBe("bukhar 102 hai, 3 din se");
  });
});
