// Text normalisation shared by the red-flag detector and the medicine guard.
// Goal: make "Saans  nahi aa rahi!!", "साँस नहीं" and "सांस नहीं" compare equal.

export const BOUNDARY = "|";

const ZERO_WIDTH = /[​-‍﻿]/g;
const DEVANAGARI_NUKTA = /़/g;
const ODIA_NUKTA = /଼/g;
const CHANDRABINDU = /ँ/g; // ँ -> ं (people use both)
const SENTENCE_BREAK = /[.!?;:\n\r।॥,]+/g;
const OTHER_PUNCT = /[^\p{L}\p{M}\p{N}\s|]/gu;

export function normalizeText(input: string): string {
  return input
    .normalize("NFC")
    .toLowerCase()
    .replace(ZERO_WIDTH, "")
    .replace(DEVANAGARI_NUKTA, "")
    .replace(ODIA_NUKTA, "")
    .replace(CHANDRABINDU, "ं")
    .replace(/['’`]/g, "") // can't -> cant
    .replace(/-/g, " ")
    .replace(SENTENCE_BREAK, ` ${BOUNDARY} `)
    .replace(OTHER_PUNCT, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(input: string): string[] {
  const normalized = normalizeText(input);
  return normalized ? normalized.split(" ") : [];
}

export function isLatin(token: string): boolean {
  return /^[a-z0-9]+$/.test(token);
}

/** Edit distance counting an adjacent swap ("pian" / "pain") as one edit. Early exit above `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, d[i - 2]![j - 2]! + 1);
      d[i]![j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

function isAdjacentSwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const diff = [...a].flatMap((c, i) => (c === b[i] ? [] : [i]));
  return diff.length === 2 && diff[1] === diff[0]! + 1 && a[diff[0]!] === b[diff[1]!] && a[diff[1]!] === b[diff[0]!];
}

/**
 * Does a text token match a keyword token?
 * - Indic scripts: prefix match (Odia/Hindi attach suffixes: ଛାତିରେ starts with ଛାତି).
 * - Latin (English/Hinglish/romanised Odia): exact, short suffix ("behoshi" ~ "behosh"),
 *   or a small typo for longer words. Same first letter is required for typos so
 *   "never" can't match "fever".
 */
export function tokenMatches(textToken: string, keywordToken: string): boolean {
  if (textToken === keywordToken) return true;
  if (!isLatin(keywordToken)) {
    return textToken.startsWith(keywordToken) && textToken.length - keywordToken.length <= 6;
  }
  if (!isLatin(textToken)) return false;
  if (keywordToken.length >= 4 && textToken.startsWith(keywordToken) && textToken.length - keywordToken.length <= 3) {
    return true;
  }
  if (textToken[0] !== keywordToken[0]) return false;
  if (keywordToken.length === 4) return isAdjacentSwap(textToken, keywordToken); // "pian" -> "pain"
  if (keywordToken.length < 4) return false;
  const maxEdits = keywordToken.length >= 9 ? 2 : 1;
  return editDistance(textToken, keywordToken, maxEdits) <= maxEdits;
}
