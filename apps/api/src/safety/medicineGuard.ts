import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeText } from "./normalize.js";

// Hard, code-level guard: the AI's patient-facing text must never contain a
// medicine name or a dose. If it does, the response is rejected (and retried
// once, then replaced with a safe fallback). The prompt asks for the same
// thing, but this check doesn't trust the prompt.

export interface MedicineViolation {
  kind: "medicine" | "dose";
  match: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.resolve(here, "..", "..", "safety-data", "medicines.json");

interface MedicineData {
  latin: string[];
  indic: string[];
}

let data: MedicineData | null = null;
function loadData(): MedicineData {
  if (!data) data = JSON.parse(readFileSync(DATA_FILE, "utf8")) as MedicineData;
  return data;
}

// Doses: "500 mg", "5ml", "2 tablets", "1-0-1", "twice a day", "दिन में दो बार", Hindi/Odia unit words.
const DOSE_PATTERNS: RegExp[] = [
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|ml|gm|g|iu|units?)\b/i,
  /\b\d+(\.\d+)?\s?(tablets?|tabs?|capsules?|caps?|drops?|puffs?|sachets?|spoons?|teaspoons?|tsp)\b/i,
  /\b[01]\s?-\s?[01]\s?-\s?[01]\b/,
  /\b(once|twice|thrice|\d+\s?times)\s+(a|per|every)\s+(day|daily)\b/i,
  /\b(BD|TDS|TID|QID|BID|HS|SOS)\b/, // prescription shorthand, uppercase only
  /(\d+|एक|दो|तीन|चार|आधी|आधा)\s?(गोली|गोलियां|टैबलेट|कैप्सूल|चम्मच|बूंद|एमजी|मिलीग्राम)/,
  /दिन\s?में\s?(एक|दो|तीन|चार|\d+)\s?बार/,
  /(\d+|ଗୋଟିଏ|ଦୁଇ|ତିନି|ଅଧା)\s?(ଟାବଲେଟ|ବଟିକା|ଚାମଚ|ଟୋପା|ମି\.?ଗ୍ରା)/,
  /din\s?(me|mein)\s?(ek|do|teen|\d+)\s?(baar|bar)\b/i,
  /\b(ek|do|teen|aadhi|\d+)\s?(goli|golis|tablet|chammach)\b/i,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

let latinRegex: RegExp | null = null;
function getLatinRegex(): RegExp {
  if (!latinRegex) {
    const names = loadData()
      .latin.map((n) => normalizeText(n))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp);
    latinRegex = new RegExp(`(?:^|[^a-z0-9])(${names.join("|")})(?=$|[^a-z0-9])`, "i");
  }
  return latinRegex;
}

export function findMedicineViolations(text: string): MedicineViolation[] {
  if (!text) return [];
  const violations: MedicineViolation[] = [];

  for (const pattern of DOSE_PATTERNS) {
    const m = text.match(pattern);
    if (m) violations.push({ kind: "dose", match: m[0] });
  }

  const normalized = normalizeText(text);
  const latin = normalized.match(getLatinRegex());
  if (latin?.[1]) violations.push({ kind: "medicine", match: latin[1] });

  for (const name of loadData().indic) {
    const n = normalizeText(name);
    if (n && normalized.includes(n)) violations.push({ kind: "medicine", match: name });
  }

  return violations;
}
