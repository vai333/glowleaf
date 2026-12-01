// Merge the AI's reading with deterministic code signals into a ReplyReading.
// Rule: anything the code sees (opt-out words, exclusivity/usage words, odd amount shapes)
// can only push toward the SAFE path; the AI can never lift a safety flag.

import { extractAmounts } from "./money.ts";
import { evaluateText, mergeAi } from "./evaluate.ts";
import { extraTermSignal, hasOptOut, takesBackYes, type ExtraTerm } from "./text.ts";
import type { ReplyReading } from "./decide.ts";

export type AiClass = {
  intent: "YES" | "ASK" | "DECLINE" | "UNCLEAR" | "OPT_OUT" | "NO_ACTION" | "EXTRA_TERMS";
  yes?: boolean;
  askAmount?: number | null;
  extraTerm?: ExtraTerm;
  optOut?: boolean;
  injection?: boolean;
  confidence?: number;
  concern?: "none" | "slight" | "clear"; // the AI reader's view of hesitation / worry in the reply
  concernNotes?: string[];
};

export function buildReading(cleanText: string, ai: AiClass, autoReply: boolean): ReplyReading {
  const sig = extractAmounts(cleanText);
  const extra: ExtraTerm =
    extraTermSignal(cleanText) ?? (ai.intent === "EXTRA_TERMS" ? ai.extraTerm ?? "change_request" : ai.extraTerm ?? null);
  const optOut = hasOptOut(cleanText) || !!ai.optOut || ai.intent === "OPT_OUT";
  const askAmount =
    ai.askAmount != null && sig.amounts.includes(Math.round(ai.askAmount)) ? Math.round(ai.askAmount) : null;
  // Code can only make a reading SAFER: a "yes" that is doubted, refused or questioned in the same message is not a yes.
  const doubted = takesBackYes(cleanText);
  const rawYes = !!ai.yes || ai.intent === "YES";
  const intent: ReplyReading["intent"] =
    ai.intent === "OPT_OUT" || ai.intent === "EXTRA_TERMS" ? "UNCLEAR" : ai.intent === "YES" && doubted ? "UNCLEAR" : ai.intent;
  return {
    intent,
    yes: rawYes && !doubted,
    amounts: sig.amounts,
    askAmount,
    range: sig.range,
    tax: sig.tax,
    perUnit: sig.perUnit,
    foreignCurrency: sig.foreignCurrency,
    barter: sig.barter,
    optOut,
    extraTerm: extra,
    autoReply,
    lowConfidence: typeof ai.confidence === "number" && ai.confidence < 0.5,
    quote: cleanText.slice(0, 300),
    evaluation: mergeAi(evaluateText(cleanText), ai.concern, ai.concernNotes),
  };
}
