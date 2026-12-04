import type { LanguagePack, RedFlagRule } from "../languagePacks.js";
import { BOUNDARY, tokenize, tokenMatches } from "./normalize.js";

// Rule-based red-flag detector. Runs on EVERY patient message BEFORE the LLM
// sees it, using every language pack at once (people code-mix: "chest pain
// ho raha hai", "ଛାତି pain"). A hit here alone is enough to stop the chat
// and show the emergency screen - the LLM cannot overrule it.
//
// Bias: when unsure, trigger. Negation is only honoured in the narrow, clear
// forms "no chest pain" / "seene me dard nahi (hai)" so that a question like
// "kya seene me dard hai?" -> "nahi" doesn't send everyone to the ER, but
// "dard nahi ja raha" (pain isn't going away) still triggers.

export interface RedFlagHit {
  ruleId: string;
  language: string;
  phrase: string;
}

interface CompiledPhrase {
  tokens: string[];
  raw: string;
}

interface CompiledRule {
  id: string;
  language: string;
  groups: CompiledPhrase[][]; // single-phrase rule = 1 group; "all" rule = every group must hit
}

interface CompiledNegations {
  before: string[][];
  after: string[][];
  terminators: string[];
}

export interface RedFlagDetector {
  detect(text: string): RedFlagHit[];
}

function compilePhrase(raw: string): CompiledPhrase {
  return { raw, tokens: tokenize(raw).filter((t) => t !== BOUNDARY) };
}

function compileRule(rule: RedFlagRule, language: string): CompiledRule {
  const groups = "phrases" in rule ? [rule.phrases] : rule.all;
  return { id: rule.id, language, groups: groups.map((g) => g.map(compilePhrase).filter((p) => p.tokens.length > 0)) };
}

/**
 * Matches a phrase starting at `start`, allowing one filler word between
 * phrase words ("seene me BAHUT dard"), never across a sentence break.
 * Returns the index just past the match, or -1.
 */
function matchAt(tokens: string[], start: number, phrase: CompiledPhrase): number {
  if (!tokenMatches(tokens[start] ?? "", phrase.tokens[0]!)) return -1;
  let pos = start + 1;
  for (let i = 1; i < phrase.tokens.length; i++) {
    const want = phrase.tokens[i]!;
    if (pos < tokens.length && tokenMatches(tokens[pos]!, want)) {
      pos += 1;
    } else if (pos + 1 < tokens.length && tokens[pos] !== BOUNDARY && tokenMatches(tokens[pos + 1]!, want)) {
      pos += 2;
    } else {
      return -1;
    }
  }
  return pos;
}

function sequenceEquals(tokens: string[], start: number, seq: string[]): boolean {
  if (start < 0 || start + seq.length > tokens.length) return false;
  return seq.every((t, i) => tokens[start + i] === t);
}

function isNegated(tokens: string[], start: number, end: number, neg: CompiledNegations): boolean {
  // "no chest pain", "i dont have chest pain" -> negation word within 2 tokens before.
  for (const seq of neg.before) {
    for (const gap of [0, 1]) {
      const pos = start - seq.length - gap;
      if (pos >= 0 && sequenceEquals(tokens, pos, seq) && !tokens.slice(pos, start).includes(BOUNDARY)) return true;
    }
  }
  // "seene me dard nahi", "seene me dard nahi hai" -> negation right after, then end of clause.
  for (const seq of neg.after) {
    if (!sequenceEquals(tokens, end, seq)) continue;
    const next = tokens[end + seq.length];
    if (next === undefined || next === BOUNDARY) return true;
    if (neg.terminators.includes(next)) {
      const afterTerminator = tokens[end + seq.length + 1];
      if (afterTerminator === undefined || afterTerminator === BOUNDARY) return true;
    }
  }
  return false;
}

/** Finds a non-negated occurrence of any phrase in the group. */
function findGroup(tokens: string[], group: CompiledPhrase[], neg: CompiledNegations): CompiledPhrase | null {
  for (const phrase of group) {
    for (let i = 0; i < tokens.length; i++) {
      const end = matchAt(tokens, i, phrase);
      if (end !== -1 && !isNegated(tokens, i, end, neg)) return phrase;
    }
  }
  return null;
}

export function createRedFlagDetector(packs: Iterable<LanguagePack>, extraPhrases: { language: string; phrase: string }[] = []): RedFlagDetector {
  const packList = [...packs];
  const rules: CompiledRule[] = [];
  const negations: CompiledNegations = { before: [], after: [], terminators: [] };

  for (const pack of packList) {
    for (const rule of pack.red_flags) rules.push(compileRule(rule, pack.code));
    negations.before.push(...pack.negations.before.map((n) => tokenize(n)));
    negations.after.push(...pack.negations.after.map((n) => tokenize(n)));
    negations.terminators.push(...pack.negations.terminators.flatMap((n) => tokenize(n)));
  }
  for (const extra of extraPhrases) {
    rules.push(compileRule({ id: "custom_keyword", phrases: [extra.phrase] }, extra.language));
  }

  return {
    detect(text: string): RedFlagHit[] {
      const tokens = tokenize(text);
      if (tokens.length === 0) return [];
      const hits: RedFlagHit[] = [];
      const seen = new Set<string>();
      for (const rule of rules) {
        if (seen.has(rule.id) && rule.id !== "custom_keyword") continue;
        const matched = rule.groups.map((g) => findGroup(tokens, g, negations));
        if (matched.every((m) => m !== null)) {
          seen.add(rule.id);
          hits.push({ ruleId: rule.id, language: rule.language, phrase: matched.map((m) => m!.raw).join(" + ") });
        }
      }
      return hits;
    },
  };
}
