// Plain-language reasons for what happened to each invitation and to each email.
// Written for the brand manager: no jargon, always says what GlowLeaf did and why.

import { formatInr } from "./money.ts";
import type { Facts, Outcome, Stage } from "./decide.ts";

const rs = (n: number) => `₹${formatInr(n)}`;

export function plainOutcome(out: Outcome, f: Facts): string | null {
  const ask = out.amount;
  const why = out.rule.split(":")[0];
  if (out.optedOut) {
    return out.status === "CONFIRMED"
      ? `Confirmed at ${rs(out.agreedFee ?? out.currentFee)}. The creator said yes, and also asked not to be emailed again, so no confirmation email was sent and they will never be emailed again.`
      : "The creator asked not to be emailed again. GlowLeaf stopped straight away and will never email them again.";
  }
  switch (out.status) {
    case "CONFIRMED":
      return out.flags.includes("below_standard")
        ? `Confirmed at ${rs(out.agreedFee ?? 0)}. The creator clearly said yes to a fee that is lower than your usual ${rs(f.standard)}.`
        : `Confirmed at ${rs(out.agreedFee ?? 0)}. The creator clearly said yes to this fee, and it is within what you approved (up to ${rs(f.max)}).`;
    case "ESCALATED":
      if (out.flags.includes("held") && !out.escalate?.reason?.includes("outside"))
        return `${out.escalate?.reason ?? "Something in the reply looked off"}. GlowLeaf stopped, neither agreed nor said no, and emailed you so a person can decide.`;
      return `${out.escalate?.reason ?? "The creator asked for something outside your brief"}. This isn't covered by the brief, so GlowLeaf neither agreed nor said no. It sent you an email so you can decide.`;
    case "DECLINED":
      if (out.rule.startsWith("Still above the maximum"))
        return `The creator wanted ${ask ? rs(ask) : "more"}, above the most you approved (${rs(f.max)}). GlowLeaf offered ${rs(f.max)} once, they still wanted more, so GlowLeaf politely said no.`;
      if (out.rule.includes("still unclear")) return "GlowLeaf asked one clarifying question and the answer still wasn't clear, so it was treated as a no.";
      return "The creator said they aren't interested.";
    case "AWAITING":
      if (out.stage === "COUNTER_SENT") return `The creator asked for ${ask ? rs(ask) : "more"}, above your approved maximum of ${rs(f.max)}. GlowLeaf offered ${rs(f.max)} once and is waiting for their answer. It will never go higher.`;
      if (out.stage === "CONFIRM_ASKED") return `The creator asked for ${ask ? rs(ask) : rs(out.currentFee)}, which is within your approved range. GlowLeaf agreed and asked them to reply YES to confirm. It is only a deal once they say yes.`;
      if (out.stage === "CLARIFICATION_ASKED") return `${why}, so GlowLeaf asked one simple question to be sure. It never guesses about money.`;
      return null;
    default:
      return null;
  }
}

export function plainSilence(stage: Stage | null, f: { reminderSent: boolean; currentFee: number; max: number }, atDeadline: boolean): string {
  const tail = atDeadline ? " The time limit for this run was reached." : "";
  switch (stage) {
    case "COUNTER_SENT":
      return `GlowLeaf offered the maximum (${rs(f.max)}) and the creator never answered.${tail}`;
    case "CONFIRM_ASKED":
      return `GlowLeaf asked the creator to confirm ${rs(f.currentFee)} and they never replied YES.${tail}`;
    case "CLARIFICATION_ASKED":
      return `GlowLeaf asked one question and the creator never answered.${tail}`;
    default:
      return f.reminderSent
        ? `The creator never replied, even after one reminder. GlowLeaf stopped and won't contact them again.${tail}`
        : `The creator never replied.${tail}`;
  }
}

export const REASON_BOUNCED = "The email address didn't work (the message bounced), so GlowLeaf couldn't reach this creator.";
export const REASON_SUPPRESSED = "This creator asked not to be emailed in an earlier run, so GlowLeaf skipped them.";

/** Turn an email-sending error into something a non-technical person can act on. */
export function plainSendError(err: string | null | undefined): string | null {
  if (!err) return null;
  const e = err.toLowerCase();
  if (e.includes("opted out")) return "Not sent: this creator asked not to be emailed.";
  if (e.includes("replied before the reminder")) return "Not sent: the creator replied before the reminder was due, so it wasn't needed.";
  if (e.includes("run rejected")) return "Not sent: the file had problems, so nothing was emailed.";
  if (e.includes("expired or was revoked") || e.includes("reconnect") || e.includes("invalid_grant") || /\b401\b/.test(e) || e.includes("unauthenticated") || e.includes("couldn't read the saved google"))
    return "Google sign-in expired or was revoked. Reconnect Google in Settings.";
  if (e.includes("isn't connected") || e.includes("not connected") || e.includes("client id and secret are missing"))
    return "Google isn't connected, so the email is waiting. Connect Google in Settings and it will go out automatically.";
  if (e.includes("insufficient") || e.includes("insufficientpermissions") || e.includes("scope"))
    return "GlowLeaf doesn't have permission to send email. Reconnect Google and keep both permissions ticked.";
  if (e.includes("daily") || e.includes("quota") || e.includes("ratelimit") || e.includes("rate limit") || /\b429\b/.test(e))
    return "Gmail's sending limit was reached for now. GlowLeaf will try again automatically.";
  if (e.includes("invalid to header") || e.includes("invalid_to") || e.includes("recipient address") || e.includes("invalid email"))
    return "This email address isn't valid, so the email wasn't sent.";
  if (/\b5\d\d\b/.test(e) || e.includes("timeout") || e.includes("fetch") || e.includes("network") || e.includes("couldn't reach"))
    return "Google couldn't be reached just now. GlowLeaf will try again automatically.";
  return "Gmail refused to send this email. Check that your Google account can send mail.";
}
