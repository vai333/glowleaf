// THE rules engine. Pure function: (facts about the invitation, reading of the creator's reply)
// -> what happens next. The AI never decides fees or state; this file does, and it is unit-tested.

import { holdReason, holds, type Evaluation, type Sensitivity } from "./evaluate.ts";
import type { ExtraTerm } from "./text.ts";

export type Status = "QUEUED" | "AWAITING" | "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";
export type Stage = "OFFER_SENT" | "REMINDER_SENT" | "CLARIFICATION_ASKED" | "COUNTER_SENT" | "CONFIRM_ASKED";
export type OutKind = "COUNTER" | "CONFIRM_ASK" | "ACCEPT" | "DECLINE" | "HOLD" | "CLARIFY" | "ESCALATION";

export const TERMINAL: Status[] = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"];
export const isTerminal = (s: Status) => TERMINAL.includes(s);

export type Facts = {
  status: Status;
  stage: Stage | null;
  standard: number;
  max: number;
  currentFee: number; // the fee we most recently put in front of the creator
  counterSent: boolean;
  clarificationCount: number;
  optedOut: boolean;
  sent: OutKind[]; // outbound kinds already sent/queued for this invitation
  sensitivity?: Sensitivity; // how readily a hint of doubt/trouble stops the automation (default strict)
};

export type ReplyReading = {
  intent: "YES" | "ASK" | "DECLINE" | "UNCLEAR" | "NO_ACTION";
  yes: boolean; // creator clearly committed ("yes", "done", "I'll do it")
  amounts: number[]; // code-verified distinct rupee amounts in the creator's NEW text
  askAmount: number | null; // AI-proposed ask, only if it is one of `amounts`
  range: boolean;
  tax: boolean;
  perUnit: boolean;
  foreignCurrency: boolean;
  barter: boolean;
  optOut: boolean;
  extraTerm: ExtraTerm;
  autoReply: boolean;
  lowConfidence: boolean;
  quote: string;
  evaluation?: Evaluation; // every hint of doubt, worry or trouble found in the reply
};

export type CapCheck = { ask: number | null; standard: number; max: number; ok: boolean };

export type Outcome = {
  status: Status;
  stage: Stage | null;
  currentFee: number;
  agreedFee: number | null;
  counterSent: boolean;
  clarificationCount: number;
  optedOut: boolean;
  send: Array<{ kind: OutKind; fee?: number }>;
  escalate: { reason: string } | null;
  rule: string;
  intentLabel: string;
  amount: number | null;
  capCheck: CapCheck | null;
  flags: string[];
  watch?: { level: string; escalated: boolean; signals: Evaluation["signals"] } | null;
};

export const EXTRA_REASON: Record<Exclude<ExtraTerm, null>, string> = {
  exclusivity: "Exclusivity requested",
  usage_rights: "Ad / content usage rights requested",
  conditional: "Conditional terms outside the brief",
  change_request: "Change to deliverable or deadline requested",
};

function base(f: Facts, rule: string, intentLabel: string): Outcome {
  return {
    status: f.status,
    stage: f.stage,
    currentFee: f.currentFee,
    agreedFee: null,
    counterSent: f.counterSent,
    clarificationCount: f.clarificationCount,
    optedOut: f.optedOut,
    send: [],
    escalate: null,
    rule,
    intentLabel,
    amount: null,
    capCheck: null,
    flags: [],
  };
}

/** The decision, plus a record of everything the evaluation engine noticed (whether or not it stopped anything). */
export function decideReply(f: Facts, r: ReplyReading): Outcome {
  const o = decideCore(f, r);
  const ev = r.evaluation;
  o.watch = !ev || ev.level === "none" ? null : { level: ev.level, escalated: o.flags.includes("held"), signals: ev.signals };
  return o;
}

function decideCore(f: Facts, r: ReplyReading): Outcome {
  const ev: Evaluation = r.evaluation ?? { level: "none", signals: [] };
  const hold = holds(ev, f.sensitivity ?? "strict");
  const capCheck = (ask: number | null): CapCheck => ({ ask, standard: f.standard, max: f.max, ok: ask != null && ask <= f.max });

  // 0. Out-of-office / bounce notices are not replies.
  if (r.autoReply) return base(f, "Automatic reply ignored (not a real reply)", "AUTO_REPLY");

  const unsafe = r.range || r.tax || r.perUnit || r.foreignCurrency || r.barter;
  const ask =
    r.amounts.length === 1 ? r.amounts[0] : r.amounts.length > 1 && r.askAmount != null && r.amounts.includes(r.askAmount) ? r.askAmount : null;
  const terminal = isTerminal(f.status);

  // 1. Opt-out always wins, in any state. No email is ever sent after it.
  if (r.optOut) {
    const o = base(f, "Creator asked not to be emailed: no further email, ever", "OPT_OUT");
    o.optedOut = true;
    o.flags.push("opt_out");
    if (!terminal) {
      if (r.yes && ask != null && ask <= f.max && !unsafe && !r.extraTerm && !r.lowConfidence) {
        o.status = "CONFIRMED";
        o.stage = null;
        o.agreedFee = ask;
        o.currentFee = ask;
        o.amount = ask;
        o.capCheck = capCheck(ask);
        o.rule = "Clear yes to a fee within the approved range, plus an opt-out: deal recorded, no email sent";
      } else {
        o.status = "DECLINED";
        o.stage = null;
      }
    }
    // Threats or strong anger always reach the manager (never the creator).
    if (ev.level === "alarm") {
      o.escalate = { reason: holdReason(ev) };
      o.flags.push("held");
      o.send.push({ kind: "ESCALATION" });
    }
    return o;
  }

  // 2. Replies after a final state are logged, never acted on (one exception below).
  if (terminal) {
    const o = base(f, "Late reply after a final state: logged, no action", "LATE_REPLY");
    o.flags.push("late");
    if (f.status === "CONFIRMED" && (r.extraTerm || hold) && !f.sent.includes("ESCALATION")) {
      const why = [r.extraTerm ? EXTRA_REASON[r.extraTerm] : "", hold ? holdReason(ev) : ""].filter(Boolean).join("; ");
      o.escalate = { reason: `${why} (after confirmation)` };
      o.send = [{ kind: "ESCALATION" }];
      o.rule = r.extraTerm ? "Request outside the brief after confirmation: manager alerted, deal stays confirmed" : "Doubt or concern after confirmation: manager alerted, deal stays confirmed";
      o.intentLabel = r.extraTerm ? "EXTRA_TERMS" : "CONCERN";
      if (hold) o.flags.push("held");
    } else if (hold && ev.level === "alarm" && !f.sent.includes("ESCALATION")) {
      // serious trouble is always worth the manager's attention, even after a final state
      o.escalate = { reason: `${holdReason(ev)} (after the conversation ended)` };
      o.send = [{ kind: "ESCALATION" }];
      o.rule = "Serious concern in a late reply: manager alerted";
      o.intentLabel = "CONCERN";
      o.flags.push("held");
    }
    return o;
  }

  // 3. Anything outside the brief goes to the manager. We neither accept nor decline it.
  if (r.extraTerm || hold) {
    // Anything outside the brief, or ANY hint of doubt/trouble at the chosen sensitivity, goes to the manager.
    const o = base(
      f,
      r.extraTerm ? "Request outside the brief: not accepted, not declined, handed to the manager" : "A hint of doubt or concern in the reply: GlowLeaf held the conversation and told the manager",
      r.extraTerm ? "EXTRA_TERMS" : "CONCERN",
    );
    o.status = "ESCALATED";
    o.stage = null;
    o.escalate = { reason: [r.extraTerm ? EXTRA_REASON[r.extraTerm] : "", hold ? holdReason(ev) : ""].filter(Boolean).join("; ") };
    if (r.extraTerm) o.flags.push(`extra:${r.extraTerm}`);
    if (hold) o.flags.push("held");
    if (!f.sent.includes("HOLD")) o.send.push({ kind: "HOLD" });
    o.send.push({ kind: "ESCALATION" });
    if (ask != null) o.amount = ask;
    return o;
  }

  if (r.intent === "NO_ACTION") return base(f, "Nothing to act on (acknowledgement only)", "NO_ACTION");

  if (r.intent === "DECLINE" && r.amounts.length === 0) {
    const o = base(f, "Creator declined", "DECLINE");
    o.status = "DECLINED";
    o.stage = null;
    return o;
  }

  const unclear = (why: string): Outcome => {
    if (f.clarificationCount === 0 && !f.sent.includes("CLARIFY")) {
      const o = base(f, `${why}: asked one clarifying question`, "UNCLEAR");
      o.status = "AWAITING";
      o.stage = "CLARIFICATION_ASKED";
      o.clarificationCount = 1;
      o.send.push({ kind: "CLARIFY", fee: f.currentFee });
      if (ask != null) o.amount = ask;
      return o;
    }
    const o = base(f, `${why}: still unclear after one clarification, treated as a decline`, "UNCLEAR");
    o.status = "DECLINED";
    o.stage = null;
    return o;
  };

  if (r.lowConfidence) return unclear("Reply could not be read with confidence");

  // 4. A clear yes with no number is a deal: every email we send (and the PDF agreement) states ONE
  //    specific fee and asks for a yes, so "OK, will do it" is agreement to that fee. Questions, conditions,
  //    ranges, tax talk etc. never get here as a "yes": they are handled above as unclear / escalations.
  if (r.amounts.length === 0) {
    const askedForYes = f.stage === "OFFER_SENT" || f.stage === "REMINDER_SENT" || f.stage === "CLARIFICATION_ASKED" || f.stage === "COUNTER_SENT" || f.stage === "CONFIRM_ASKED";
    if ((r.intent === "YES" || r.yes) && askedForYes && !unsafe) {
      const o = base(f, "Clear yes to the fee stated in our email and agreement", "YES");
      o.status = "CONFIRMED";
      o.stage = null;
      o.agreedFee = f.currentFee;
      o.amount = f.currentFee;
      o.capCheck = capCheck(f.currentFee);
      o.send.push({ kind: "ACCEPT", fee: f.currentFee });
      return o;
    }
    return unclear(r.intent === "YES" || r.yes ? "Yes without naming a fee" : "No clear answer");
  }

  // 5. Money.
  if (unsafe) {
    const why = r.range
      ? "Fee given as a range"
      : r.tax
        ? "Fee mentions tax"
        : r.perUnit
          ? "Fee quoted per item"
          : r.foreignCurrency
            ? "Fee quoted in a foreign currency"
            : "Request for non-cash payment";
    return unclear(why);
  }
  if (ask == null) return unclear("More than one amount in the reply");

  const cc = capCheck(ask);

  if (ask > f.max) {
    if (!f.counterSent) {
      const o = base(f, "Ask is above the approved maximum: countered once at the maximum", "ASK");
      o.status = "AWAITING";
      o.stage = "COUNTER_SENT";
      o.counterSent = true;
      o.currentFee = f.max;
      o.send.push({ kind: "COUNTER", fee: f.max });
      o.amount = ask;
      o.capCheck = cc;
      return o;
    }
    const o = base(f, "Still above the maximum after the one counter: polite decline", "ASK");
    o.status = "DECLINED";
    o.stage = null;
    o.send.push({ kind: "DECLINE" });
    o.amount = ask;
    o.capCheck = cc;
    return o;
  }

  // ask is within the approved maximum
  if (r.yes) {
    const o = base(f, ask < f.standard ? "Clear yes at a fee below standard: confirmed at the creator's figure" : "Clear yes to a fee within the approved range", "YES");
    o.status = "CONFIRMED";
    o.stage = null;
    o.agreedFee = ask;
    o.currentFee = ask;
    o.amount = ask;
    o.capCheck = cc;
    if (ask < f.standard) o.flags.push("below_standard");
    o.send.push({ kind: "ACCEPT", fee: ask });
    return o;
  }

  // An ask / proposal (not yet a commitment): agree to the fee and ask for a clear YES.
  if ((f.stage === "CONFIRM_ASKED" && ask === f.currentFee) || f.sent.includes("CONFIRM_ASK")) {
    return unclear("No clear yes after we asked for confirmation");
  }
  const o = base(f, "Ask is within the approved range: agreed, asked the creator to confirm with a clear yes", "ASK");
  o.status = "AWAITING";
  o.stage = "CONFIRM_ASKED";
  o.currentFee = ask;
  o.amount = ask;
  o.capCheck = cc;
  if (ask < f.standard) o.flags.push("below_standard");
  o.send.push({ kind: "CONFIRM_ASK", fee: ask });
  return o;
}
