// Deterministic amount extraction. The LLM may *propose* an amount, but only a number that
// appears in the creator's own (quote-stripped) text, as parsed here, can ever be used.

export type AmountSignals = {
  amounts: number[]; // distinct rupee amounts found, ascending order of appearance
  range: boolean; // "12-14k"
  tax: boolean; // "+GST", "plus tax", "net of TDS"
  perUnit: boolean; // "12k per reel", "each"
  foreignCurrency: boolean; // $, USD, EUR, AED...
  barter: boolean; // "free", "barter", "product only"
};

const DEVANAGARI = "०१२३४५६७८९";
export function normalizeDigits(s: string): string {
  return s.replace(/[०-९]/g, (d) => String(DEVANAGARI.indexOf(d)));
}

const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function wordsToNumber(words: string): number | null {
  const parts = words.toLowerCase().replace(/-/g, " ").split(/\s+/).filter(Boolean);
  let n = 0;
  for (const p of parts) {
    if (p in ONES) n += ONES[p];
    else if (p in TENS) n += TENS[p];
    else if (p === "and") continue;
    else if (p === "hundred") n = (n === 0 ? 1 : n) * 100;
    else return null;
  }
  return n > 0 ? n : null;
}

// The part after "thousand": "five hundred", "five hundred fifty", or plain digits like "500".
const WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const TAIL_WORDS = new RegExp(`^\\s*(?:and\\s+)?((?:(?:${WORDS}|hundred|and)[\\s-]*)*\\bhundred(?:[\\s-]+(?:and[\\s-]+)?(?:(?:${WORDS})[\\s-]*)*)?)`, "i");
const TAIL_DIGITS = /^\s*(?:and\s+)?(\d{1,3})(?![\d,.]|\s*(?:%|k\b|thousand|lakh|reels?|stories|story|posts?|videos?|days?|months?|weeks?|hours?|followers?|st\b|nd\b|rd\b|th\b))/i;
function addTail(value: number, rest: string): number {
  if (value % 1000 !== 0) return value;
  const w = TAIL_WORDS.exec(rest);
  if (w) {
    const n = wordsToNumber(w[1]);
    if (n != null && n > 0 && n < 1000) return value + n;
  }
  const d = TAIL_DIGITS.exec(rest);
  if (d) {
    const n = parseInt(d[1], 10);
    if (n > 0 && n < 1000) return value + n;
  }
  return value;
}

const NOT_MONEY_AFTER =
  /^\s*(followers?|subs(cribers)?|views?|likes?|people|audience|months?|weeks?|days?|years?|reels?|stories|story|posts?|videos?|hours?|%|percent|st\b|nd\b|rd\b|th\b|pm\b|am\b)/i;

export function extractAmounts(rawText: string): AmountSignals {
  const text = normalizeDigits(rawText).replace(/ /g, " ");
  const lower = text.toLowerCase();
  const found: number[] = [];
  const push = (n: number) => {
    if (Number.isFinite(n) && n > 0 && !found.includes(n)) found.push(Math.round(n));
  };

  // Numeric: optional currency, number with commas/decimals, optional multiplier suffix.
  const numRe =
    /(?<cur>(?<![a-z])(?:₹|rs\.?|inr|\$|usd|eur|€|aed))?\s*(?<num>\d[\d,]*(?:\.\d+)?)\s*(?<suf>k\b|thousand\b|thou\b|grand\b|haz+a+r\b|haj+a+r\b|हज़ार|हजार|lakhs?\b|lacs?\b|l\b|\/-)?/gi;
  let m: RegExpExecArray | null;
  const rangeSpans: Array<[number, number]> = [];
  while ((m = numRe.exec(text))) {
    const g = m.groups!;
    const after = text.slice(m.index + m[0].length);
    const numStr = g.num.replace(/,/g, "");
    let value = parseFloat(numStr);
    if (!Number.isFinite(value)) continue;
    const suf = (g.suf || "").toLowerCase();
    const cur = (g.cur || "").toLowerCase();
    const thousandWord = suf === "thousand" || suf === "thou" || suf === "grand" || suf.startsWith("haz") || suf.startsWith("haj") || suf === "हज़ार" || suf === "हजार";
    if (suf === "k" || thousandWord) value *= 1000;
    else if (suf.startsWith("lakh") || suf.startsWith("lac") || suf === "l") value *= 100000;
    if (thousandWord) value = addTail(value, after);
    // Date-ish / unit-ish numbers are never money unless explicitly marked as money.
    const hasMoneyMarker = !!cur || !!suf;
    if (NOT_MONEY_AFTER.test(after) && !cur) continue;
    if (!hasMoneyMarker && value < 1000) continue; // bare small numbers ("2 reels", "15th")
    if (!hasMoneyMarker && numStr.replace(/\D/g, "").length >= 8) continue; // phone numbers etc.
    if (g.cur && /^(\$|usd|eur|€|aed)$/i.test(g.cur)) continue; // foreign: flagged below, not counted as INR
    push(value);
    rangeSpans.push([m.index, m.index + m[0].length]);
  }

  // Spelled-out: "twelve thousand", "twenty five thousand"
  const wordRe = new RegExp(`\\b((?:(?:${WORDS}|hundred|and)[\\s-]*)+)\\s*(thousand|hazaar|hazar|hajaar|hajar|grand|lakh|lac)\\b`, "gi");
  while ((m = wordRe.exec(text))) {
    const base = wordsToNumber(m[1]);
    if (base == null) continue;
    const isK = /^(thousand|hazaar|hazar|hajaar|hajar|grand)$/i.test(m[2]);
    const mult = isK ? 1000 : 100000;
    push(isK ? addTail(base * mult, text.slice(m.index + m[0].length)) : base * mult);
  }

  // Hindi/Hinglish "12 hazaar" is caught by the numeric branch via the `hazaar` suffix.

  const range =
    /\d[\d,.]*\s*(?:k|thousand|hazaar|lakh)?\s*(?:-|–|—|to)\s*\d[\d,.]*\s*(?:k|thousand|hazaar|lakh)?/i.test(text) &&
    found.length >= 1 &&
    !/\b\d{1,2}\s*(?:-|to)\s*\d{1,2}\s*(?:months?|days?|weeks?|stories|reels?)/i.test(lower);
  const tax = /\b(gst|tds|tax(es)?|\+\s*gst|plus gst|net of|excluding gst|inclusive of)\b/i.test(lower);
  const perUnit =
    /\b(per|each|every)\s*(reel|story|stories|post|video|deliverable)s?\b|\b(reel|story|stories|post|video)s?\s+each\b|\/\s*(reel|story|post|video)\b/i.test(lower);
  const foreignCurrency = /(\$|€|\busd\b|\beur\b|\baed\b|\bdollars?\b|\bpounds?\b|\bgbp\b)/i.test(text);
  const barter = /\b(barter|free|product only|only product|in exchange for product|no fee|without fee|gift(ed)?)\b/i.test(lower);

  return { amounts: found, range, tax, perUnit, foreignCurrency, barter };
}

export function formatInr(n: number): string {
  return new Intl.NumberFormat("en-IN").format(n);
}
