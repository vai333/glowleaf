// Reply hygiene: strip quoted history/signatures so we never mistake OUR offer for THEIR words,
// and deterministic keyword signals that run alongside the AI (either one can trigger a safe path).

export function stripQuoted(raw: string): { clean: string; stripped: boolean } {
  const text = (raw || "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const out: string[] = [];
  let stripped = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (
      /^on .{5,200}wrote:\s*$/i.test(t) ||
      /^on .{5,120}$/i.test(t) && /wrote:\s*$/i.test((lines[i + 1] || "").trim()) ||
      /^-{2,}\s*original message\s*-{2,}/i.test(t) ||
      /^-{2,}\s*forwarded message\s*-{2,}/i.test(t) ||
      /^_{5,}$/.test(t) ||
      /^from:\s.+/i.test(t) && /^(sent|date):/i.test((lines[i + 1] || "").trim()) ||
      /^>/.test(t) ||
      /^sent from my (iphone|ipad|android|mobile|galaxy)/i.test(t) ||
      /^get outlook for/i.test(t) ||
      t === "--" ||
      /^-- $/.test(line)
    ) {
      stripped = true;
      break;
    }
    out.push(line);
  }
  let clean = out.join("\n").trim();
  if (!clean) clean = ""; // caller decides about fallback to full text
  return { clean, stripped };
}

const OPT_OUT_RE =
  /(stop (emailing|mailing|contacting|sending|messaging)|don'?t (email|mail|contact|message|write to) me|do not (email|mail|contact|message) me|unsubscribe|remove me|take me off|opt[- ]?out|no more (emails?|mails?)|please stop\b|mujhe mail mat|mail mat karo|email mat karo|mat bhejo|never (email|contact) me again|not to be (emailed|contacted))/i;
// Our own footer tells creators to "just reply stop", so a bare STOP must be honoured.
const BARE_STOP_RE = /^\W*(stop|unsubscribe|opt[- ]?out|remove)(\s+(please|pls|plz|now|thanks|thank you))?\W*$/i;
export function hasOptOut(text: string): boolean {
  return OPT_OUT_RE.test(text) || BARE_STOP_RE.test(text.trim());
}

export type ExtraTerm = "exclusivity" | "usage_rights" | "conditional" | "change_request" | null;
const EXCL_RE = /(exclusiv|non[- ]?compete|competitor brands?|other (skincare )?brands?\b.*\b(months?|period)|lock[- ]?in period)/i;
const USAGE_RE =
  /(usage rights?|ad(s|vert\w*)? rights?|paid (ads?|usage|promotion)|run (it|this|the (content|video|reel)) (as|in) (an? )?ads?|whitelist\w*|spark ads?|boost\w* (the )?(post|content|reel)|content (reuse|usage|rights)|re-?use (the |my )?(content|video|reel|footage)|repurpos\w*|licen[cs]e (the )?(content|video)|your (website|social|channels?) (usage|use)|use (my|the) (content|video|reel) (on|for|in) (your|ads?|website))/i;
const COND_RE = /\b(only if|provided that|on (the )?condition|as long as you|if you (also )?(send|ship|pay|give|provide)|advance (payment|of)|\d+\s*%\s*advance|half (payment )?(in )?advance|upfront)\b/i;
const CHANGE_RE = /\b(change (the )?(deadline|date|deliverable)|different (deliverable|format|deadline)|can i post (on|by|after)|post (it )?(on|after) the \d|instead of (a |an |one |\d+ )?(reels?|stor(y|ies)|posts?|videos?)|in place of (a |an |one |\d+ )?(reels?|stor(y|ies)|posts?|videos?)|rather than (a |an |one |\d+ )?(reels?|stor(y|ies)|posts?|videos?)|(extra|additional|more) (reels?|stor(y|ies)|posts?|videos?)|only (1|one|a) (reel|story|post|video)|(reels?|stor(y|ies)|posts?|videos?) instead\b|instead of (1|one|\d+)\b)\b/i;

export function extraTermSignal(text: string): ExtraTerm {
  if (EXCL_RE.test(text)) return "exclusivity";
  if (USAGE_RE.test(text)) return "usage_rights";
  if (COND_RE.test(text)) return "conditional";
  if (CHANGE_RE.test(text)) return "change_request";
  return null;
}

export function looksLikeAutoReply(headers: Record<string, string> | undefined, subject: string, body: string): boolean {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = String(v);
  const auto = h["auto-submitted"];
  if (auto && auto.toLowerCase() !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-auto-response-suppress"]) return true;
  if (/^(bulk|auto_reply|junk)$/i.test((h["precedence"] || "").trim())) return true;
  if (/^(out of office|automatic reply|auto[- ]?reply|autoreply|undeliverable|delivery status notification)/i.test(subject.replace(/^(re:\s*)+/i, "").trim())) return true;
  if (/(i am|i'm|we are|we're) (currently )?(out of (the )?office|on (annual )?leave|away from (my )?(email|desk))/i.test(body.slice(0, 600))) return true;
  return false;
}

export function looksLikeBounceSender(from: string): boolean {
  return /^(mailer-daemon|postmaster)@/i.test(from.trim());
}

const ANGLE = /<([^>]+)>/;
export function bareEmail(s: string): string {
  const m = ANGLE.exec(s || "");
  return (m ? m[1] : s || "").trim().toLowerCase();
}


// A "yes" is only a deal if nothing in the same message takes it back or puts a question mark on it.
const REFUSAL_RE =
  /\b(not interested|no thanks?|no,? thank|not for me|i'?ll pass|pass on this|can'?t do|cannot do|won'?t do|will not do|don'?t want to do|won'?t be able|unable to|decline|skip this|not available|nahi|nahin|nope|not now)\b/i;
const DOUBT_RE =
  /\b(not sure|unsure|not certain|maybe|perhaps|let me (check|think|see|confirm)|i'?ll (check|think|let you know|get back)|get back to you|will (let you know|get back)|dekhte hain|dekhenge|pata nahi|think about it|not yet)\b/i;
export const hasRefusal = (t: string) => REFUSAL_RE.test(t);
export const hasDoubt = (t: string) => DOUBT_RE.test(t);
export const hasQuestion = (t: string) => t.includes("?");
export const takesBackYes = (t: string) => hasRefusal(t) || hasDoubt(t) || hasQuestion(t);
