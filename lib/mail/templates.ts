// Every creator-facing email: a designed HTML version plus a short, structured plain-text version.
// Numbers come from the database, never from the AI. Every subject starts with the bracketed
// invite ID, except the two manager emails whose subjects the brief fixes exactly:
// "ESCALATION [INV-004]" and "Creator outreach summary".

import { formatInr } from "../domain/money.ts";
import type { OutKind } from "../domain/decide.ts";
import { bullets, button, card, check, esc, eyebrow, h1, layout, mailto, p, small } from "./html.ts";
import { paymentShort, type Terms } from "./terms.ts";

export type TplCtx = {
  inviteCode: string; // e.g. INV-001
  creatorName: string;
  creatorEmail: string;
  product: string;
  deliverable: string;
  postDeadline: string;
  niche?: string;
  managerEmail: string;
  fee?: number; // the specific fee this email is about
  reason?: string;
  notices?: string[];
  quote?: string;
  replyTo?: string | null; // the private reply address (drives the one-tap buttons)
  copy?: { intro: string; nudge: string; thanks: string };
  terms?: Terms;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function prettyDate(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return s;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
const first = (name: string) => name.trim().split(/\s+/)[0] || "there";
const rs = (n: number) => `Rs ${formatInr(n)}`;
const inr = (n: number) => `₹${formatInr(n)}`;
const DEFAULT_TERMS: Terms = { paymentDays: 15, advancePercent: 0, liveDays: 30 };

export type Email = { subject: string; text: string; html?: string };
export type CreatorKind = Exclude<OutKind, "ESCALATION"> | "OPENER" | "REMINDER";

/** Which emails travel with a PDF agreement, and which version of it. */
export const PDF_FOR: Partial<Record<CreatorKind, "OFFER" | "CONFIRMED">> = {
  OPENER: "OFFER",
  CONFIRM_ASK: "OFFER",
  COUNTER: "OFFER",
  ACCEPT: "CONFIRMED",
};

function rows(c: TplCtx, fee: number) {
  const t = c.terms ?? DEFAULT_TERMS;
  return [
    { label: "Campaign", value: c.product },
    { label: "You create", value: c.deliverable },
    { label: "Post by", value: prettyDate(c.postDeadline) },
    { label: "Your fee", value: inr(fee), big: true },
    { label: "Payment", value: paymentShort(fee, t) },
  ];
}

function factsText(c: TplCtx, fee: number): string {
  const t = c.terms ?? DEFAULT_TERMS;
  return [
    "THE COLLAB",
    `  Campaign:   ${c.product}`,
    `  You create: ${c.deliverable}`,
    `  Post by:    ${prettyDate(c.postDeadline)}`,
    `  Your fee:   ${rs(fee)}`,
    `  Payment:    ${paymentShort(fee, t)}`,
  ].join("\n");
}

const sign = "Team GlowLeaf";

export function renderCreatorEmail(kind: CreatorKind, c: TplCtx): Email {
  const id = `[${c.inviteCode}]`;
  const hi = `Hi ${first(c.creatorName)},`;
  const fee = c.fee ?? 0;
  const stem = `GlowLeaf x ${c.product}`;
  const intro = c.copy?.intro ?? `We love your content and think ${c.product} would fit your audience.`;
  const reply = (subject: string, body: string) => (c.replyTo ? mailto(c.replyTo, `Re: ${subject}`, body) : null);
  const yes = (subject: string) => reply(subject, `YES, ${rs(fee)}`);
  const talk = (subject: string) => reply(subject, "Hi! Could we do Rs ____ instead?");
  const buttons = (subject: string, yesLabel: string, withTalk = true) => {
    const y = yes(subject);
    if (!y) return p(`Just reply to this email with YES to accept.`, { muted: true, size: 14 });
    const t = talk(subject);
    return `<div style="margin:2px 0 14px;">${button(yesLabel, y)}${withTalk && t ? button("Talk about the fee", t, "ghost") : ""}</div>`;
  };
  const attached = "The agreement is attached as a PDF. Replying YES means you agree to it.";

  switch (kind) {
    case "OPENER": {
      const subject = `${id} ${stem}: collab invite`;
      const html = layout({
        preheader: `${c.deliverable} for ${c.product}, ${inr(fee)}. Reply YES to accept.`,
        body:
          eyebrow("Collab invite") +
          h1("Let's create together") +
          p(hi, { mb: 8 }) +
          p(intro) +
          card(rows(c, fee)) +
          buttons(subject, `Accept ${inr(fee)}`) +
          p("To accept, just reply to this email with “Yes”. That is all you need to do.", { size: 15, mb: 6 }) +
          small("Want a different fee, or have a question? Reply with your number or your question and we will get back to you.") +
          small(attached),
      });
      const text = `${hi}

${intro}

${factsText(c, fee)}

TO ACCEPT
  Reply YES (or just say "OK, I'll do it").
  Want a different fee? Reply with your number.

The agreement is attached as a PDF. Replying YES means you agree to it.

${sign}`;
      return { subject, text, html };
    }
    case "REMINDER": {
      const subject = `${id} Quick reminder: ${stem}`;
      const nudge = c.copy?.nudge ?? "Just a gentle nudge on our invite. A quick reply helps us plan.";
      const html = layout({
        preheader: `A gentle reminder about ${c.product}. A quick yes or no is all we need.`,
        body:
          eyebrow("Quick reminder") +
          h1("Still keen?") +
          p(hi, { mb: 8 }) +
          p(nudge) +
          card(rows(c, fee).filter((r) => ["Post by", "Your fee"].includes(r.label))) +
          buttons(subject, `Accept ${inr(fee)}`, false) +
          small("The agreement came attached to our first email."),
      });
      const text = `${hi}

${nudge}

  Campaign: ${c.product}
  Post by:  ${prettyDate(c.postDeadline)}
  Your fee: ${rs(fee)}

If you're in, reply YES. If not, a quick "no" helps us plan.

${sign}`;
      return { subject, text, html };
    }
    case "CLARIFY": {
      const subject = `${id} One quick question: ${stem}`;
      const yesBtn = reply(subject, `YES, ${rs(fee)}`);
      const noBtn = reply(subject, "No, thank you");
      const html = layout({
        preheader: `Are you happy at ${inr(fee)}? A simple yes or no is perfect.`,
        body:
          eyebrow("One quick question") +
          h1("Just to be sure") +
          p(hi, { mb: 8 }) +
          p(`Thanks for replying! So we get it right: are you happy to create ${c.deliverable} for ${c.product} at ${inr(fee)}?`) +
          (yesBtn && noBtn ? `<div style="margin:2px 0 14px;">${button(`Yes, ${inr(fee)} works`, yesBtn)}${button("No, thanks", noBtn, "ghost")}</div>` : p("A simple yes or no is perfect.", { muted: true, size: 14 })),
      });
      const text = `${hi}

Thanks for replying! So we get it right: are you happy to create ${c.deliverable} for ${c.product} at ${rs(fee)}?

A simple yes or no is perfect.

${sign}`;
      return { subject, text, html };
    }
    case "CONFIRM_ASK": {
      const subject = `${id} Confirming your fee: ${stem}`;
      const html = layout({
        preheader: `${inr(fee)} works for us. Reply YES to confirm.`,
        body:
          eyebrow("Fee agreed") +
          h1("Almost there") +
          p(hi, { mb: 8 }) +
          p(`Thanks for being upfront. ${inr(fee)} works for us.`) +
          card(rows(c, fee)) +
          buttons(subject, `Confirm ${inr(fee)}`, false) +
          small("The updated agreement is attached as a PDF. Replying YES means you agree to it."),
      });
      const text = `${hi}

Thanks for being upfront. ${rs(fee)} works for us.

${factsText(c, fee)}

TO CONFIRM
  Reply YES (or just say "OK, I'll do it") and we'll finalise.

The updated agreement is attached as a PDF. Replying YES means you agree to it.

${sign}`;
      return { subject, text, html };
    }
    case "COUNTER": {
      const subject = `${id} Our final offer: ${stem}`;
      const html = layout({
        preheader: `Our best offer is ${inr(fee)}. Reply YES to accept.`,
        body:
          eyebrow("Our best offer") +
          h1("Our final offer") +
          p(hi, { mb: 8 }) +
          p(`Thank you for sharing your rate. We've thought about it, and the most we can do for this collaboration is ${inr(fee)}.`) +
          card(rows(c, fee)) +
          buttons(subject, `Accept ${inr(fee)}`, false) +
          small("If it doesn't work for you, we completely understand. " + attached),
      });
      const text = `${hi}

Thank you for sharing your rate. We've thought about it, and the most we can do for this collaboration is ${rs(fee)}.

${factsText(c, fee)}

TO ACCEPT
  Reply YES (or just say "OK, I'll do it"). If it doesn't work, we completely understand.

The agreement is attached as a PDF. Replying YES means you agree to it.

${sign}`;
      return { subject, text, html };
    }
    case "DECLINE": {
      const subject = `${id} Thanks, ${stem}`;
      const html = layout({
        preheader: "Thank you for considering it.",
        body:
          eyebrow("Thank you") +
          h1("Maybe next time") +
          p(hi, { mb: 8 }) +
          p("Thank you for considering it, and for your honesty on pricing. We can't go beyond our last offer this time, so we'll pause here.") +
          p("We'd love to work together on a future campaign. Wishing you the best."),
      });
      const text = `${hi}

Thank you for considering it, and for your honesty on pricing. We can't go beyond our last offer this time, so we'll pause here. We'd love to work together on a future campaign.

Wishing you the best,
${sign}`;
      return { subject, text, html };
    }
    case "ACCEPT": {
      const subject = `${id} Thank you, you're confirmed: ${stem}`;
      const thanks = c.copy?.thanks ?? `So glad to be working together. We can't wait to see your take on ${c.product}.`;
      const html = layout({
        preheader: `You're confirmed at ${inr(fee)}. Your agreement is attached.`,
        body:
          check() +
          eyebrow("You're confirmed") +
          h1("Welcome aboard") +
          p(hi, { mb: 8 }) +
          p(thanks) +
          card(rows(c, fee)) +
          eyebrow("What happens next", "#5c6155") +
          bullets([`Our brand manager (${c.managerEmail}) will send you the product and the brief.`, `Please post by ${prettyDate(c.postDeadline)}.`, "After you post, send us your invoice and we will pay you within the time in your agreement."]) +
          small("Your confirmed agreement is attached as a PDF for your records."),
      });
      const text = `${hi}

${thanks}

You're confirmed!

${factsText(c, fee)}

WHAT HAPPENS NEXT
  - Our brand manager (${c.managerEmail}) will send you the product and the brief.
  - Please post by ${prettyDate(c.postDeadline)}.
  - After you post, send us your invoice and we will pay you within the time in your agreement.

Your confirmed agreement is attached as a PDF.

Thank you!
${sign}`;
      return { subject, text, html };
    }
    case "HOLD": {
      const subject = `${id} ${stem}: we'll come back to you`;
      const html = layout({
        preheader: "Thanks for flagging that. Our brand team will come back to you.",
        body: eyebrow("Noted") + h1("Passed to our team") + p(hi, { mb: 8 }) + p("Thanks for flagging that. I've passed it to our brand team and they'll come back to you directly."),
      });
      const text = `${hi}

Thanks for flagging that. I've passed it to our brand team and they'll come back to you directly.

${sign}`;
      return { subject, text, html };
    }
  }
}

export function renderEscalation(c: TplCtx): Email {
  const subject = `ESCALATION [${c.inviteCode}]`;
  const quote = (c.quote ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
  const notes = (c.notices ?? []).slice(0, 5);
  const html = layout({
    preheader: `${c.creatorName} asked for something outside the brief.`,
    footer: "GlowLeaf Outreach &middot; You only receive escalations and the final summary.",
    body:
      eyebrow("Needs your decision", "#8a2d0b") +
      h1(notes.length && !/outside|brief/i.test(c.reason ?? "") ? "Worth a human look" : "Outside the brief") +
      p(`${c.creatorName} replied on ${c.inviteCode} and GlowLeaf wants you to take a look. It has not agreed to or declined anything new.`) +
      card([
        { label: "Creator", value: `${c.creatorName} (${c.creatorEmail})` },
        { label: "Campaign", value: c.product },
        { label: "Request", value: c.reason ?? "Needs your decision" },
        { label: "Their words", value: quote ? `“${quote}”` : "-" },
        ...(c.fee ? [{ label: "Offer so far", value: inr(c.fee) }] : []),
        ...(notes.length ? [{ label: "What GlowLeaf noticed", value: notes.join(" · ") }] : []),
      ]) +
      `<div style="margin:2px 0 8px;">${button(`Reply to ${first(c.creatorName)}`, `mailto:${c.creatorEmail}?subject=${encodeURIComponent(`Re: [${c.inviteCode}] GlowLeaf x ${c.product}`)}`)}</div>` +
      small("The creator got a short holding note. Nothing is agreed until you reply to them."),
  });
  const text = `Hi,

${c.creatorName} (${c.creatorEmail}) replied on ${c.inviteCode} (${c.product}) with a request outside our brief: ${c.reason ?? "needs your decision"}.

We have not agreed to or declined anything${c.fee ? `. Offered fee so far: ${rs(c.fee)}` : ""}.

Their words: "${quote}"
${notes.length ? `\nWhat GlowLeaf noticed:\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Please reply to them directly.

GlowLeaf Outreach`;
  return { subject, text, html };
}

export function renderSummary(lines: string[]): Email {
  // Lines only: exactly one pipe-delimited line per invitation, nothing else to trip a parser.
  return { subject: "Creator outreach summary", text: lines.join("\n") };
}

export function summaryLine(inviteCode: string, status: string, agreedFee: number | null): string {
  const s = status === "CONFIRMED" || status === "DECLINED" || status === "NO_RESPONSE" || status === "ESCALATED" ? status : "NO_RESPONSE";
  return `${inviteCode} | ${s} | ${s === "CONFIRMED" && agreedFee != null ? agreedFee : "-"}`;
}

export { esc as _esc };
