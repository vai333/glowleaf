// The evaluation engine. It reads every creator reply for ANY hint of doubt, worry or trouble and says
// how serious it looks. Plain rules, so it works with no AI key; the AI reader can add to what it finds
// but can never take anything away. What happens next depends on the sensitivity setting:
//
//   level     meaning                                   off     balanced   strict
//   info      worth knowing (other offers, audience)    note    note       note
//   doubt     hesitation, hedging, wants time/checks    note    note       STOP + email manager
//   concern   complaint, payment/safety/contract worry  note    STOP+email STOP + email manager
//   alarm     anger, legal/threat language              STOP    STOP       STOP + email manager
//
// "Note" means it is recorded and shown on the dashboard, and GlowLeaf carries on as normal.

export type Level = "none" | "info" | "doubt" | "concern" | "alarm";
export type SignalLevel = Exclude<Level, "none">;
export type Sensitivity = "off" | "balanced" | "strict";
export type Signal = { code: string; level: SignalLevel; label: string; quote: string };
export type Evaluation = { level: Level; signals: Signal[] };

export const RANK: Record<Level, number> = { none: 0, info: 1, doubt: 2, concern: 3, alarm: 4 };
export const NONE: Evaluation = { level: "none", signals: [] };

type Rule = { code: string; level: SignalLevel; label: string; re: RegExp };

const RULES: Rule[] = [
  /* ------------------------------------------------ alarm */
  {
    code: "legal",
    level: "alarm",
    label: "Legal or threat language",
    re: /\b(lawyers?|advocate|legal (action|notice|team|case|trouble)|sue|suing|court|consumer (forum|court)|police|fir|cheat(ing|ed)?|fraud(ster)?|scam(mer)?|defam(ation|e)|expose (you|this|your)|go public|report (you|this|your)|black ?list|bad review|review bomb|viral)\b/i,
  },
  { code: "harass", level: "alarm", label: "Strong complaint about being contacted", re: /\b(spam(ming)?|harass(ing|ment)?|stop (bothering|harassing|spamming)|leave me alone)\b/i },
  {
    code: "anger-severe",
    level: "alarm",
    label: "Strong anger",
    re: /\b(horrible|terrible|worst|disgust(ing|ed)|pathetic|fed up|outrageous|shameful|furious|appalling|nonsense)\b/i,
  },
  /* ------------------------------------------------ concern */
  {
    code: "anger",
    level: "concern",
    label: "Complaint or anger",
    re: /\b(unprofessional|disappoint(ed|ing)|angry|upset|annoy(ed|ing)|frustrat(ed|ing)|insult(ing|ed)?|ridiculous|unacceptable|waste of (my )?time|low ?ball(ing)?|peanuts|rude|this is a joke|unhappy|not happy|bad experience)\b/i,
  },
  {
    code: "dislike",
    level: "concern",
    label: "Negative feeling about the brand or product",
    re: /\b(don'?t like|didn'?t like|do not like|dislike|hate|not (keen|impressed))\b/i,
  },
  {
    code: "payment",
    level: "concern",
    label: "Payment worry",
    re: /((?<!thanks in )(?<!thank you in )(?<!thx in )\badvance( payment)?\b|\bup ?front\b|pay (me )?(first|before|in advance)|payment (delay|delayed|issue|problem|terms|proof|guarantee|timeline|on time)|late payment|(not|never) (been )?paid|unpaid|still waiting for (my )?(payment|money)|didn'?t pay|how (soon|long) (will|do) you pay|when (will|do) you pay|guarantee (the )?payment)\b/i,
  },
  {
    code: "contact",
    level: "concern",
    label: "Asked to speak to someone",
    re: /\b(call me|give me a call|phone call|whatsapp|dm me|speak (to|with)|talk (to|with) (someone|you|a (person|human)|your|the)|your manager|the manager|someone senior|senior person|zoom|google meet|video call|can we (meet|talk|call))\b/i,
  },
  {
    code: "product",
    level: "concern",
    label: "Product or safety concern",
    re: /\b(allerg(y|ic|ies)|side[- ]effects?|reaction|rash|break ?outs?|sensitive skin|acne[- ]prone|ingredients?|parabens?|sulphates?|cruelty[- ]free|vegan|certif(ied|ication)|dermatolog(ist|ical)|clinically|safe (for|to use)|not safe|harmful|toxic|doesn'?t (suit|work)|didn'?t (suit|work)|did not (suit|work))\b/i,
  },
  {
    code: "contract",
    level: "concern",
    label: "Contract or cancellation worry",
    re: /\b(clauses?|penalt(y|ies)|terminat(e|ion)|liabilit(y|ies)|nda|non[- ]disclosure|refund|cancel(l?ation|led|ing)?|breach|indemn(ity|ify)|jurisdiction|arbitration)\b|\b(contract|agreement|terms|conditions)\b[^.!?\n]{0,40}\b(unclear|confus(ing|ed)|problem|issue|unfair|not (ok|okay|fine|acceptable)|too (strict|harsh|long)|change|modify|edit|review|lawyer|worried|concern)\b/i,
  },
  {
    code: "deadline",
    level: "concern",
    label: "Deadline or timing worry",
    re: /\b(deadline|date|timeline)\b[^.!?\n]{0,30}\b(tight|short|impossible|difficult|hard|extend|extension|postpone|later|shift|move|change)\b|\b(need|want) (more|some) time\b|\bcan'?t (make|meet|do) (the )?(deadline|date)\b/i,
  },
  {
    code: "first",
    level: "concern",
    label: "Asked for something first",
    re: /\b(send (me )?(a )?(sample|product|kit|hamper)|sample first|product first|try (it |the product )?first|receive (the )?product first)\b/i,
  },
  /* ------------------------------------------------ doubt */
  {
    code: "hedge",
    level: "doubt",
    label: "Hesitation",
    re: /\b(i guess|i suppose|i think so|i think i can|probably|possibly|perhaps|might|maybe|not (really |fully |100% |totally )?(sure|certain|confident)|unsure|undecided|hopefully|should be (ok|okay|fine|possible)|kind of|sort of|sorta|kinda|we'?ll see|let'?s see|will try|i'?ll try|try(ing)? my best|if possible|if (it|that|everything) works|if i can|if i get (the )?time|it depends|depends on|tentative(ly)?|provisional(ly)?|subject to|on the fence|hesitant|hesitating|iffy|not convinced|doubtful|second thoughts|reconsider)\b/i,
  },
  {
    code: "defer",
    level: "doubt",
    label: "Wants time or wants to check first",
    re: /\b(let me (check|think|see|confirm|discuss|talk|ask|speak|get back|consult)|i'?ll (check|think|discuss|consult|talk to|ask|speak|get back|let you know|revert)|get back to you|think (about|over) it|need (some )?time to (think|decide|check)|discuss (it )?with (my )?(team|manager|agency|partner|husband|wife|family|friend)|check with (my )?(team|manager|agency|partner)|will let you know|will revert)\b/i,
  },
  {
    code: "worry",
    level: "doubt",
    label: "Worry or confusion",
    re: /\b(worried|worry|concerned|nervous|anxious|confus(ed|ing)|don'?t understand|do not understand|not clear|unclear|what does (this|that) mean|can you explain)\b/i,
  },
  {
    code: "yes-but",
    level: "doubt",
    label: "Agreement with a \"but\"",
    re: /\b(yes|yeah|ok|okay|sure|fine|done|agreed?|alright|sounds good)\b[^.!?\n]{0,40}\b(but|however|although|though|except|only if|provided)\b/i,
  },
  { code: "ok-question", level: "doubt", label: "Hesitant agreement", re: /\b(ok|okay|sure|fine|yes|alright)\s*\?+\s*$/im },
  {
    code: "hindi",
    level: "doubt",
    label: "Hesitation (Hindi)",
    re: /\b(shayad|soch (ke|kar|lunga|lungi)|sochna|sochenge|dekhte hain|dekhenge|pata nahi|manager se (puch|baat)|team se (puch|baat)|agar possible)\b/i,
  },
  {
    code: "availability",
    level: "doubt",
    label: "Availability worry",
    re: /\b(busy|travel(l)?ing|out of (town|station)|on leave|vacation|holiday|exams?|unwell|sick|not (well|feeling well)|hospital|emergency|family (function|emergency)|wedding|bereavement)\b/i,
  },
  { code: "sarcasm", level: "doubt", label: "Possible sarcasm", re: /\b(yeah right|sure,? because|oh great|how generous|wow,? (thanks|generous))\b/i },
  /* ------------------------------------------------ info (noted only) */
  {
    code: "pressure",
    level: "info",
    label: "Mentions other offers or audience size (information only)",
    re: /\b(other brands?|another brand|competitors?|someone else|other offers?|better offers?|higher offers?|offered me|rival|others pay|market rate|followers|subscribers|audience|reach|engagement)\b/i,
  },
];

const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);

/** Read a creator's NEW text (quoted history already removed) and list everything worth a human's attention. */
export function evaluateText(text: string): Evaluation {
  const t = String(text ?? "").slice(0, 6000);
  const signals: Signal[] = [];
  for (const r of RULES) {
    const m = r.re.exec(t);
    if (m) signals.push({ code: r.code, level: r.level, label: r.label, quote: short(m[0]) });
  }
  return summarise(signals);
}

function summarise(signals: Signal[]): Evaluation {
  signals.sort((a, b) => RANK[b.level] - RANK[a.level]);
  return { level: signals[0]?.level ?? "none", signals };
}

/** The AI reader may ADD a hint (never remove one). Its notes are short, plain, and sanitised. */
export function mergeAi(ev: Evaluation, concern?: string | null, notes?: unknown): Evaluation {
  if (concern !== "slight" && concern !== "clear") return ev;
  const note = Array.isArray(notes) && typeof notes[0] === "string" ? short(String(notes[0]).replace(/[<>{}\[\]]/g, "")) : "";
  const sig: Signal =
    concern === "clear"
      ? { code: "ai-concern", level: "concern", label: "Worry or complaint noticed by the AI reader", quote: note }
      : { code: "ai-doubt", level: "doubt", label: "Hesitation noticed by the AI reader", quote: note };
  if (ev.signals.some((s) => RANK[s.level] >= RANK[sig.level] && s.level !== "info")) return ev; // rules already caught it
  return summarise([...ev.signals, sig]);
}

/** Does this evaluation stop the automation and email the manager, at this sensitivity? */
export function holds(ev: Evaluation, sensitivity: Sensitivity): boolean {
  if (ev.level === "alarm") return true;
  if (ev.level === "concern") return sensitivity !== "off";
  if (ev.level === "doubt") return sensitivity === "strict";
  return false;
}

const WORD: Record<SignalLevel, string> = { info: "Note", doubt: "Slight doubt", concern: "Concern", alarm: "Serious concern" };

/** One plain sentence for the manager, built from the strongest signals. */
export function holdReason(ev: Evaluation): string {
  const top = ev.signals.filter((s) => s.level !== "info").slice(0, 2);
  if (!top.length) return "Something in the reply needs a human";
  const parts = top.map((s) => `${s.label}${s.quote ? ` (“${s.quote}”)` : ""}`);
  return `${WORD[ev.level as SignalLevel]} noticed in the reply: ${parts.join("; ")}`;
}

/** Short bullet lines for the manager's escalation email. */
export function noticeLines(ev: Evaluation): string[] {
  return ev.signals.filter((s) => s.level !== "info").map((s) => `${s.label}${s.quote ? `: “${s.quote}”` : ""}`);
}
