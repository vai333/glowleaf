// Load an invitation for the manager's composer, and queue the manager's own email to the creator.

import { formatInr } from "../domain/money.ts";
import { query, tx } from "../db.ts";
import { amountsAboveCap, defaultSubject, draftEmail, eligibility, normaliseSubject, renderManagerEmail, STANCES, type Stance, type WriteCtx } from "../mail/manager-email.ts";
import { queueOut } from "../mail/send.ts";
import { ensureSettings } from "../settings.ts";

export async function loadWriteCtx(invitationId: string): Promise<(WriteCtx & { runId: string }) | null> {
  const r = await query(
    `SELECT i.*, cr.name AS creator_name, cr.email AS creator_email, cr.standard_fee, cr.max_fee,
            EXISTS (SELECT 1 FROM suppressions s WHERE s.email = lower(cr.email)) AS suppressed
     FROM invitations i JOIN creators cr ON cr.id = i.creator_id WHERE i.id = $1`,
    [invitationId],
  );
  const i = r.rows[0];
  if (!i) return null;
  return {
    runId: i.run_id,
    inviteCode: i.invite_code,
    status: i.status,
    optedOut: i.opted_out,
    suppressed: i.suppressed,
    bounced: i.bounced,
    creatorName: i.creator_name,
    creatorEmail: i.creator_email,
    product: i.product,
    deliverable: i.deliverable,
    postDeadline: i.post_deadline,
    managerEmail: i.manager_email,
    currentFee: i.current_fee,
    agreedFee: i.agreed_fee,
    standardFee: i.standard_fee,
    maxFee: i.max_fee,
    escalationReason: i.escalation_reason,
    escalationQuote: i.escalation_quote,
  };
}

export type DraftResult = { status: number; body: Record<string, unknown> };

export async function draftForManager(invitationId: string, stance: unknown, notes: unknown): Promise<DraftResult> {
  await ensureSettings();
  const c = await loadWriteCtx(invitationId);
  if (!c) return { status: 404, body: { ok: false, error: "Invitation not found." } };
  const el = eligibility(c);
  if (!el.canWrite) return { status: 422, body: { ok: false, error: el.reason } };
  if (!STANCES.includes(stance as Stance)) return { status: 400, body: { ok: false, error: "Choose how the email should respond." } };
  const note = typeof notes === "string" ? notes.trim().slice(0, 600) : "";
  const d = await draftEmail(c, stance as Stance, note);
  return { status: 200, body: { ok: true, subject: defaultSubject(c), body: d.body, by: d.by } };
}

export async function sendForManager(invitationId: string, subject: unknown, body: unknown, confirmAboveCap: boolean): Promise<DraftResult & { queued?: boolean }> {
  await ensureSettings();
  const c = await loadWriteCtx(invitationId);
  if (!c) return { status: 404, body: { ok: false, error: "Invitation not found." } };
  const el = eligibility(c);
  if (!el.canWrite) return { status: 422, body: { ok: false, error: el.reason } };
  const text = typeof body === "string" ? body.replace(/\r\n/g, "\n").trim() : "";
  if (text.split(/\s+/).filter(Boolean).length < 3) return { status: 422, body: { ok: false, error: "Write a short message first. The email is empty." } };
  if (text.length > 5000) return { status: 422, body: { ok: false, error: "That email is very long (over 5,000 characters). Please shorten it." } };
  const subj = normaliseSubject(typeof subject === "string" ? subject : "", c);

  // Money check: the manager may decide to go higher, but never by accident.
  const above = amountsAboveCap(text, c.maxFee);
  if (above.length && !confirmAboveCap) {
    return {
      status: 409,
      body: {
        ok: false,
        warning: "above_cap",
        maxFee: c.maxFee,
        amounts: above,
        message: `This email mentions ₹${above.map((a) => formatInr(a)).join(", ₹")}, which is above the most you approved for ${c.creatorName} (₹${formatInr(c.maxFee)}). Check the number, or confirm you mean it.`,
      },
    };
  }

  // A double click must not send twice.
  const dup = await query(`SELECT id FROM messages WHERE invitation_id=$1 AND direction='out' AND kind ~ '^MANAGER_[0-9]+$' AND body_raw=$2 AND created_at > now() - interval '2 minutes' LIMIT 1`, [invitationId, text]);
  if (dup.rows[0]) return { status: 200, body: { ok: true, duplicate: true, messageId: dup.rows[0].id } };

  const email = renderManagerEmail(c, subj, text);
  const id = await tx(async (cl) => {
    const n = (await cl.query(`SELECT count(*)::int AS n FROM messages WHERE invitation_id=$1 AND direction='out' AND kind ~ '^MANAGER_[0-9]+$'`, [invitationId])).rows[0].n;
    const messageId = await queueOut(cl, { runId: c.runId, invitationId, kind: `MANAGER_${n + 1}`, to: c.creatorEmail, subject: email.subject, body: email.text, html: email.html });
    if (messageId) await cl.query(`UPDATE invitations SET handled = true, last_activity_at = now() WHERE id = $1 AND escalation_reason IS NOT NULL`, [invitationId]);
    return messageId;
  });
  if (!id) return { status: 409, body: { ok: false, error: "Another email was being sent at the same moment. Please try again." } };
  return { status: 200, body: { ok: true, messageId: id }, queued: true };
}
