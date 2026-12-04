// Removes personal identifiers before any text goes to an LLM provider.
// The original text is still stored in our own DB (for the patient and,
// with consent, the doctor) - only the copy sent outside is masked.

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
// Indian mobile (+91 / 0 prefix optional, spaces/dashes allowed), and any other long digit run.
const PHONE = /(?:\+?91[\s-]?|\b0)?\b[6-9](?:[\s-]?\d){9}\b/g;
const AADHAAR = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const LONG_DIGITS = /\b\d{7,}\b/g;
const PINCODE = /\b[1-9]\d{5}\b/g;
const NAME_INTRO =
  /(my name is|i am called|mera naam|mera nam|मेरा नाम|ମୋ ନାମ|mo nama)\s+([A-Za-zऀ-ॿ଀-୿]+(?:\s+[A-Za-zऀ-ॿ଀-୿]+)?)/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface MaskOptions {
  /** Real names we know about (patient, family member). Each word of 3+ letters is masked. */
  knownNames?: (string | null | undefined)[];
}

export function maskPII(text: string, options: MaskOptions = {}): string {
  let out = text
    .replace(EMAIL, "[EMAIL]")
    .replace(AADHAAR, "[ID]")
    .replace(PHONE, "[PHONE]")
    .replace(LONG_DIGITS, "[NUMBER]")
    .replace(PINCODE, "[PINCODE]")
    .replace(NAME_INTRO, (_m, intro: string) => `${intro} [NAME]`);

  const words = new Set<string>();
  for (const name of options.knownNames ?? []) {
    for (const word of (name ?? "").split(/\s+/)) {
      if (word.trim().length >= 3) words.add(word.trim());
    }
  }
  for (const word of [...words].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegExp(word)}(?![\\p{L}\\p{M}])`, "giu"), "[NAME]");
  }
  return out;
}
