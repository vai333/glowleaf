// Read-side queries shaped exactly like docs/API.md.

import { cfg } from "../config.ts";
import { kvGet, query } from "../db.ts";
import { ensureSettings } from "../settings.ts";
import { plainSendError } from "../domain/plain.ts";
import { eligibility } from "../mail/manager-email.ts";
import { replyToFor } from "../mail/send.ts";
import { googleStatus } from "../google/oauth.ts";
import { formatInr } from "../domain/money.ts";

const COUNT_SQL = `
  count(*) FILTER (WHERE i.status='CONFIRMED') AS "CONFIRMED",
  count(*) FILTER (WHERE i.status='DECLINED') AS "DECLINED",
  count(*) FILTER (WHERE i.status='NO_RESPONSE') AS "NO_RESPONSE",
  count(*) FILTER (WHERE i.status='ESCALATED') AS "ESCALATED",
  count(*) FILTER (WHERE i.status IN ('QUEUED','AWAITING')) AS "IN_PROGRESS",
  count(*) AS total`;

const num = (v: unknown) => Number(v ?? 0);
const counts = (r: any) => ({
  CONFIRMED: num(r.CONFIRMED),
  DECLINED: num(r.DECLINED),
  NO_RESPONSE: num(r.NO_RESPONSE),
  ESCALATED: num(r.ESCALATED),
  IN_PROGRESS: num(r.IN_PROGRESS),
});

export async function getStatus() {
  await ensureSettings();
  const c = cfg();
  return {
    demoMode: c.demoMode,
    google: await googleStatus(),
    llm: c.openrouterKey ? ("openrouter" as const) : ("fallback" as const),
    devRedirect: c.devRedirectTo,
    emailMode: c.emailMode,
    lastTickAt: await kvGet("last_tick_at"),
    serverTime: new Date().toISOString(),
    timers: c.timers,
  };
}

export async function listRuns() {
  const r = await query(
    `SELECT ru.id, ru.campaign, ru.file_name, ru.status, ru.uploaded_at, ru.deadline_at, ${COUNT_SQL}
     FROM runs ru LEFT JOIN invitations i ON i.run_id = ru.id
     GROUP BY ru.id ORDER BY ru.uploaded_at DESC LIMIT 50`,
  );
  return {
    runs: r.rows.map((x) => ({
      id: x.id,
      campaign: x.campaign,
      fileName: x.file_name,
      status: x.status,
      uploadedAt: x.uploaded_at,
      deadlineAt: x.deadline_at,
      total: num(x.total),
      counts: counts(x),
    })),
  };
}

function nextActionOf(i: any): { text: string; at: string } | null {
  if (i.opted_out) return null;
  if (i.status === "QUEUED") return { text: "Sending the offer now", at: new Date().toISOString() };
  if (i.status !== "AWAITING" || !i.next_action_at) return null;
  let text = "Mark as No response if still silent";
  if (i.next_action_kind === "REMINDER") text = "Send the one reminder if still silent";
  else if (i.stage === "CLARIFICATION_ASKED") text = "Mark as No response if there is no answer";
  else if (i.stage === "COUNTER_SENT") text = "Mark as No response if there is no answer to the final offer";
  else if (i.stage === "CONFIRM_ASKED") text = "Mark as No response if they do not confirm";
  return { text, at: new Date(i.next_action_at).toISOString() };
}

function waitingReason(i: any): string | null {
  if (i.status === "QUEUED") return "GlowLeaf is about to send the first email.";
  if (i.status !== "AWAITING") return null;
  const fee = `₹${formatInr(i.current_fee)}`;
  switch (i.stage) {
    case "OFFER_SENT":
      return `The first email offered ${fee}. GlowLeaf is waiting for a reply.`;
    case "REMINDER_SENT":
      return "The creator hasn't replied, so GlowLeaf sent its one reminder. It won't send another.";
    default:
      return null;
  }
}

function invitationShape(i: any, deliveryProblem: string | null = null) {
  return {
    reason: i.outcome_reason ?? waitingReason(i),
    deliveryProblem,
    id: i.id,
    inviteCode: i.invite_code,
    creatorName: i.creator_name,
    creatorEmail: i.creator_email,
    niche: i.niche ?? "",
    product: i.product,
    deliverable: i.deliverable,
    postDeadline: i.post_deadline,
    status: i.status,
    stage: i.status === "AWAITING" ? i.stage : null,
    standardFee: i.standard_fee,
    maxFee: i.max_fee,
    currentFee: i.current_fee,
    agreedFee: i.agreed_fee,
    optedOut: i.opted_out,
    nextAction: nextActionOf(i),
    escalationReason: i.escalation_reason,
    escalationQuote: i.escalation_quote,
    escalationHandled: i.handled,
    watch: i.watch ?? null,
    lastActivityAt: i.last_activity_at,
  };
}

const INV_SQL = `SELECT i.*, cr.name AS creator_name, cr.email AS creator_email, cr.niche, cr.standard_fee, cr.max_fee
                 FROM invitations i JOIN creators cr ON cr.id = i.creator_id`;

export async function getRunDetail(id: string) {
  const run = (await query(`SELECT * FROM runs WHERE id=$1`, [id])).rows[0];
  if (!run) return null;
  const invs = (await query(`${INV_SQL} WHERE i.run_id=$1 ORDER BY i.invite_code`, [id])).rows;
  const sums = (await query(`SELECT manager_email, sent_at FROM summary_sends WHERE run_id=$1 AND send_state='sent' ORDER BY sent_at`, [id])).rows;
  const unmatched = (
    await query(
      `SELECT id, from_email, subject, body_clean, created_at FROM messages
       WHERE direction='in' AND invitation_id IS NULL AND 'unmatched' = ANY(flags) ORDER BY created_at DESC LIMIT 20`,
    )
  ).rows;
  const bad = (
    await query(
      `SELECT DISTINCT ON (invitation_id) invitation_id, kind, send_error FROM messages
       WHERE run_id=$1 AND direction='out' AND send_state IN ('failed','dead') AND send_error IS NOT NULL
         AND send_error NOT ILIKE 'creator opted out%' AND send_error NOT ILIKE 'creator replied before%' AND send_error NOT ILIKE 'run rejected%'
       ORDER BY invitation_id, created_at DESC`,
      [id],
    )
  ).rows;
  const problemOf = new Map<string, string>(bad.map((b) => [b.invitation_id, plainSendError(b.send_error) ?? "An email could not be sent."]));
  const deadSummaries = (await query(`SELECT manager_email, send_error FROM summary_sends WHERE run_id=$1 AND send_state IN ('failed','dead')`, [id])).rows;
  const c = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, IN_PROGRESS: 0 };
  let committed = 0;
  let nextCheck: Date | null = null;
  for (const i of invs) {
    if (i.status === "QUEUED" || i.status === "AWAITING") {
      c.IN_PROGRESS++;
      if (i.next_action_at && (!nextCheck || new Date(i.next_action_at) < nextCheck)) nextCheck = new Date(i.next_action_at);
    } else c[i.status as keyof typeof c]++;
    if (i.status === "CONFIRMED" && i.agreed_fee) committed += i.agreed_fee;
  }
  return {
    run: {
      id: run.id,
      campaign: run.campaign,
      fileName: run.file_name,
      status: run.status,
      managerEmails: [...new Set(invs.map((i) => i.manager_email))],
      uploadedAt: run.uploaded_at,
      deadlineAt: run.deadline_at,
      completedAt: run.completed_at,
      summarySentAt: sums.length ? sums[sums.length - 1].sent_at : null,
      summaries: sums.map((s) => ({ managerEmail: s.manager_email, sentAt: s.sent_at })),
      validationErrors: run.validation_errors ?? null,
    },
    counts: c,
    committed,
    nextCheckAt: nextCheck ? nextCheck.toISOString() : null,
    invitations: invs.map((i) => invitationShape(i, problemOf.get(i.id) ?? null)),
    deliveryProblems: [
      ...invs.filter((i) => problemOf.has(i.id)).map((i) => ({ inviteCode: i.invite_code, creatorName: i.creator_name, text: problemOf.get(i.id)! })),
      ...deadSummaries.map((d) => ({ inviteCode: "Summary", creatorName: d.manager_email, text: `The summary email to ${d.manager_email} could not be sent. ${plainSendError(d.send_error) ?? ""}`.trim() })),
    ],
    unmatched: unmatched.map((m) => ({ id: m.id, fromEmail: m.from_email, subject: m.subject, snippet: String(m.body_clean).slice(0, 200), receivedAt: m.created_at })),
  };
}

export async function getInvitationDetail(id: string) {
  const i = (await query(`${INV_SQL} WHERE i.id=$1`, [id])).rows[0];
  if (!i) return null;
  const msgs = (await query(`SELECT * FROM messages WHERE invitation_id=$1 ORDER BY created_at, direction DESC`, [id])).rows;
  const suppressed = (await query(`SELECT 1 FROM suppressions WHERE email = lower($1)`, [i.creator_email])).rowCount! > 0;
  const el = eligibility({ status: i.status, optedOut: i.opted_out, suppressed, bounced: i.bounced });
  const decs = (await query(`SELECT d.*, m.created_at AS msg_at FROM decisions d JOIN messages m ON m.id=d.message_id WHERE d.invitation_id=$1 ORDER BY d.created_at`, [id])).rows;
  return {
    invitation: {
      ...invitationShape(i, null),
      campaign: i.campaign,
      managerEmail: i.manager_email,
      canWrite: el.canWrite,
      writeBlockedReason: el.reason,
      replyContext: { request: i.escalation_quote, reason: i.escalation_reason },
      replyAddress: replyToFor(i.invite_code, i.token),
    },
    messages: msgs.map((m) => ({
      id: m.id,
      direction: m.direction,
      kind: m.kind,
      subject: m.subject,
      body: m.body_raw,
      at: m.created_at,
      sendState: m.direction === "out" ? (m.send_state === "dead" ? "failed" : m.send_state) : null,
      hasHtml: !!m.body_html,
      attachment: m.attach_pdf ?? null,
      sendProblem: m.direction === "out" && ["failed", "dead"].includes(m.send_state) ? plainSendError(m.send_error) : null,
      matchedBy: m.matched_by,
      flags: m.flags ?? [],
    })),
    decisions: decs.map((d) => ({
      id: d.id,
      messageId: d.message_id,
      intent: d.intent,
      amount: d.amount,
      rule: d.rule,
      capCheck: d.cap_check,
      evaluation: d.evaluation ?? null,
      decidedBy: "rules" as const,
      classifiedBy: d.classified_by === "ai" ? ("ai" as const) : ("keywords" as const),
      at: d.created_at,
    })),
  };
}
