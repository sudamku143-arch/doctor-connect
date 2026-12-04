import type { LlmJsonRequest, LlmJsonResponse, LlmMessage, LlmProvider } from "./types.js";

// DEMO MODE - used when no real LLM key is configured (see createLlmProvider).
// It is NOT an AI: it asks a fixed list of intake questions and picks a
// specialist from simple keywords, so the whole app flow (chat, result,
// clinics, booking, clinic summary, admin) can be tested without paying for
// an API. The server-side red-flag rules still run before this, exactly as
// with the real model, so the emergency screen works the same.
//
// It returns the same JSON the real model must return and goes through the
// same validation (schema + medicine/dose guard).

type Lang = "or" | "hi" | "hinglish" | "en";

const LABEL_TO_LANG: Record<string, Lang> = { Odia: "or", Hindi: "hi", Hinglish: "hinglish", English: "en" };

interface Script {
  ack: string;
  questions: [string, string, string, string];
  done: string;
  final: (specialist: string) => string;
  reason: string;
}

const SCRIPTS: Record<Lang, Script> = {
  hinglish: {
    ack: "Samajh gaya.",
    questions: [
      "Ye takleef kab se hai? (jaise 2 din, 1 hafta)",
      "1 se 10 me takleef kitni zyada hai? (10 = bahut zyada)",
      "Kya iske saath koi aur takleef bhi hai, jaise bukhar, ulti, chakkar ya kamzori?",
      "Kya aap abhi koi dawai le rahe hain, ya kisi cheez se allergy hai?",
    ],
    done: "Dhanyavaad. Mere paas zaroori jaankari aa gayi hai. Neeche 'Result dekhein' dabayein.",
    final: (s) => `Aapke lakshan aam taur par ${s} dekhte hain. Kripya jald doctor se milein.`,
    reason: "Bataye gaye lakshanon ke aadhar par (demo mode)",
  },
  hi: {
    ack: "समझ गया।",
    questions: [
      "यह तकलीफ़ कब से है? (जैसे 2 दिन, 1 हफ़्ता)",
      "1 से 10 में तकलीफ़ कितनी ज़्यादा है? (10 = बहुत ज़्यादा)",
      "क्या इसके साथ कोई और तकलीफ़ भी है, जैसे बुखार, उल्टी, चक्कर या कमज़ोरी?",
      "क्या आप अभी कोई दवा ले रहे हैं, या किसी चीज़ से एलर्जी है?",
    ],
    done: "धन्यवाद। मेरे पास ज़रूरी जानकारी आ गई है। नीचे 'परिणाम देखें' दबाएँ।",
    final: (s) => `आपके लक्षण आम तौर पर ${s} देखते हैं। कृपया जल्द डॉक्टर से मिलें।`,
    reason: "बताए गए लक्षणों के आधार पर (डेमो मोड)",
  },
  or: {
    ack: "ବୁଝିଲି।",
    questions: [
      "ଏହି ସମସ୍ୟା କେବେଠାରୁ ହେଉଛି? (ଯେମିତି 2 ଦିନ, 1 ସପ୍ତାହ)",
      "1 ରୁ 10 ମଧ୍ୟରେ ସମସ୍ୟା କେତେ ଅଧିକ? (10 = ବହୁତ ଅଧିକ)",
      "ଏହା ସହିତ ଆଉ କିଛି ସମସ୍ୟା ଅଛି କି, ଯେମିତି ଜ୍ୱର, ବାନ୍ତି, ମୁଣ୍ଡ ବୁଲାଇବା ବା ଦୁର୍ବଳତା?",
      "ଆପଣ ଏବେ କୌଣସି ଔଷଧ ନେଉଛନ୍ତି କି, କିମ୍ବା କୌଣସି ଜିନିଷରେ ଆଲର୍ଜି ଅଛି କି?",
    ],
    done: "ଧନ୍ୟବାଦ। ମୋ ପାଖରେ ଦରକାରୀ ସୂଚନା ଆସିଗଲା। ତଳେ 'ଫଳାଫଳ ଦେଖନ୍ତୁ' ଦବାନ୍ତୁ।",
    final: (s) => `ଆପଣଙ୍କ ଲକ୍ଷଣ ସାଧାରଣତଃ ${s} ଦେଖନ୍ତି। ଦୟାକରି ଶୀଘ୍ର ଡାକ୍ତରଙ୍କୁ ଦେଖାନ୍ତୁ।`,
    reason: "କୁହାଯାଇଥିବା ଲକ୍ଷଣ ଆଧାରରେ (ଡେମୋ ମୋଡ୍)",
  },
  en: {
    ack: "I understand.",
    questions: [
      "Since when have you had this problem? (e.g. 2 days, 1 week)",
      "On a scale of 1 to 10, how bad is it? (10 = very bad)",
      "Do you have anything else along with it, like fever, vomiting, dizziness or weakness?",
      "Are you taking any medicines right now, or do you have any allergies?",
    ],
    done: "Thank you, I have the information I need. Tap 'See result' below.",
    final: (s) => `These symptoms are usually seen by a ${s}. Please see a doctor soon.`,
    reason: "Based on the symptoms you described (demo mode)",
  },
};

const SPECIALIST_LABEL: Record<Lang, Record<string, string>> = {
  en: {
    "general-physician": "general physician",
    dermatologist: "dermatologist (skin doctor)",
    dentist: "dentist",
    "ent-specialist": "ENT specialist",
    ophthalmologist: "eye specialist",
    pediatrician: "child specialist",
    gynecologist: "gynecologist",
    gastroenterologist: "stomach specialist",
    orthopedic: "bone and joint specialist",
  },
  hinglish: {
    "general-physician": "General Physician",
    dermatologist: "skin ke doctor (Dermatologist)",
    dentist: "daant ke doctor (Dentist)",
    "ent-specialist": "naak-kaan-gala ke doctor (ENT)",
    ophthalmologist: "aankh ke doctor",
    pediatrician: "bachchon ke doctor",
    gynecologist: "mahila rog doctor (Gynecologist)",
    gastroenterologist: "pet ke doctor",
    orthopedic: "haddi ke doctor (Orthopedic)",
  },
  hi: {
    "general-physician": "सामान्य चिकित्सक",
    dermatologist: "त्वचा रोग विशेषज्ञ",
    dentist: "दंत चिकित्सक",
    "ent-specialist": "नाक-कान-गला विशेषज्ञ",
    ophthalmologist: "नेत्र रोग विशेषज्ञ",
    pediatrician: "बाल रोग विशेषज्ञ",
    gynecologist: "स्त्री रोग विशेषज्ञ",
    gastroenterologist: "पेट रोग विशेषज्ञ",
    orthopedic: "हड्डी रोग विशेषज्ञ",
  },
  or: {
    "general-physician": "ସାଧାରଣ ଚିକିତ୍ସକ",
    dermatologist: "ଚର୍ମ ରୋଗ ବିଶେଷଜ୍ଞ",
    dentist: "ଦନ୍ତ ଚିକିତ୍ସକ",
    "ent-specialist": "ନାକ-କାନ-ଗଳା ବିଶେଷଜ୍ଞ",
    ophthalmologist: "ଚକ୍ଷୁ ରୋଗ ବିଶେଷଜ୍ଞ",
    pediatrician: "ଶିଶୁ ରୋଗ ବିଶେଷଜ୍ଞ",
    gynecologist: "ସ୍ତ୍ରୀ ରୋଗ ବିଶେଷଜ୍ଞ",
    gastroenterologist: "ପେଟ ରୋଗ ବିଶେଷଜ୍ଞ",
    orthopedic: "ହାଡ଼ ରୋଗ ବିଶେଷଜ୍ଞ",
  },
};

// First match wins. Simple substring keywords in all four languages.
const SPECIALIST_KEYWORDS: [string, string[]][] = [
  ["dentist", ["tooth", "teeth", "daant", "dant ", "दांत", "दाँत", "ଦାନ୍ତ", "masood", "मसूड़"]],
  ["ophthalmologist", ["eye", "aankh", "ankh", "आंख", "आँख", "ଆଖି", "akhi"]],
  ["ent-specialist", ["ear", "kaan", "कान", "କାନ", "throat", "gala ", "गला", "ଗଳା", "nose", "naak", "नाक", "ନାକ"]],
  ["dermatologist", ["skin", "rash", "itch", "khujli", "daane", "dane", "pimple", "खुजली", "दाने", "त्वचा", "ଚର୍ମ", "କୁଣ୍ଡାଇ", "kundai"]],
  ["pediatrician", ["baby", "child", "infant", "bachch", "baccha", "बच्च", "शिशु", "ପିଲା", "ଶିଶୁ", "pila "]],
  ["gynecologist", ["period", "mahwari", "masik", "pregnan", "white discharge", "माहवारी", "पीरियड", "गर्भ", "ମାସିକ", "ଗର୍ଭ"]],
  ["orthopedic", ["joint", "knee", "back pain", "ghutna", "ghutne", "kamar", "haddi", "घुटन", "कमर", "हड्डी", "जोड़", "ଆଣ୍ଠୁ", "ଅଣ୍ଟା", "ହାଡ଼"]],
  ["gastroenterologist", ["stomach", "acidity", "gas ", "loose motion", "diarrh", "pet dard", "pet me", "pet mein", "पेट", "दस्त", "ପେଟ", "jhada"]],
];

function patientTurns(messages: LlmMessage[]): string[] {
  return messages.filter((m) => m.role === "user" && !m.content.startsWith("[system check]")).map((m) => m.content.trim());
}

function pickSpecialist(text: string, allowed: Set<string>): string {
  const lower = ` ${text.toLowerCase()} `;
  for (const [code, words] of SPECIALIST_KEYWORDS) {
    if (allowed.has(code) && words.some((w) => lower.includes(w))) return code;
  }
  return "general-physician";
}

function severityScore(text: string): number | null {
  const match = text.match(/\b(10|[1-9])\b/);
  return match ? Number(match[1]) : null;
}

export class DemoLlmProvider implements LlmProvider {
  readonly name = "demo";
  readonly model = "demo-script";

  async generateJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    const label = request.system.match(/- Language: (\w+)/)?.[1] ?? "English";
    const lang: Lang = LABEL_TO_LANG[label] ?? "en";
    const script = SCRIPTS[lang];
    const allowed = new Set(
      (request.system.match(/- Allowed specialist codes: (.*)/)?.[1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
    const finalTriage = request.system.includes("FINAL STEP");

    const turns = patientTurns(request.messages);
    const [complaint = "", duration = "", severity = "", other = "", meds = ""] = turns;
    const answered = turns.length; // 1 = complaint given, ...
    const ready = finalTriage || answered >= 5;

    const specialist = pickSpecialist(turns.join(" "), allowed.size ? allowed : new Set(["general-physician"]));
    const score = severityScore(severity);
    const urgency = ready ? (score !== null && score >= 8 ? "today" : "routine") : "unknown";
    const specialistName = SPECIALIST_LABEL[lang][specialist] ?? specialist;

    let reply: string;
    let nextQuestion: string | null = null;
    if (finalTriage) {
      reply = script.final(specialistName);
    } else if (ready) {
      reply = script.done;
    } else {
      reply = script.ack;
      nextQuestion = script.questions[Math.min(answered - 1, 3)] ?? script.questions[0];
    }

    const output = {
      reply,
      next_question: nextQuestion,
      red_flags: [],
      urgency,
      specialist_code: ready ? specialist : null,
      specialist_reason: ready ? script.reason : "",
      ready_for_triage: ready,
      summary: {
        chief_complaint: complaint.slice(0, 300),
        duration: duration.slice(0, 120),
        severity: severity.slice(0, 120),
        associated_symptoms: other ? [other.slice(0, 200)] : [],
        // Patient's own words, shown only to the clinic in the pre-visit summary.
        current_medicines: meds ? [meds.slice(0, 200)] : [],
        allergies: [],
        age: null,
        sex: null,
        pregnancy: null,
        red_flags: [],
      },
    };

    return { text: JSON.stringify(output), finish: "ok", usage: { inputTokens: 0, outputTokens: 0 } };
  }
}
