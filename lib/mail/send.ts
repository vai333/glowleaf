// Transactional outbox. A message row is inserted FIRST (unique per invitation+kind), then sent through
// the manager's Gmail account. Before any retry we look in Gmail's Sent folder for the earlier attempt, so a
// crash or retry can never produce a second email.

import type { PoolClient } from "pg";
import { cfg } from "../config.ts";
import { pool, query } from "../db.ts";
import { ensureSettings } from "../settings.ts";
import { plainSendError } from "../domain/plain.ts";
import { contractForMessage } from "../pdf/for-message.ts";
import { buildContractPdf } from "../pdf/contract.ts";
import { LEAF_PNG_BASE64 } from "./logo-png.ts";
import { findSentByRfcId, findSentBySubject, getMessage, sendRaw } from "../google/gmail.ts";
import { getAccessToken } from "../google/oauth.ts";
import { buildMime, toBase64Url, type MimePart } from "./mime.ts";
import { LOGO_CID, TEST_NOTE_MARKER, esc } from "./html.ts";
import type { Terms } from "./terms.ts";

const MAX_ATTEMPTS = 5;
const SUBJECT_RE = /^\[INV-[A-Za-z0-9_-]+\]/;
const ESCALATION_RE = /^ESCALATION \[INV-[A-Za-z0-9_-]+\]$/;
export const SUMMARY_SUBJECT = "Creator outreach summary";

/** Central guard: every creator-facing subject must start with the invite ID. */
export function assertSubject(kind: string, subject: string) {
  if (kind === "SUMMARY") {
    if (subject !== SUMMARY_SUBJECT) throw new Error(`bad summary subject: ${subject}`);
  } else if (kind === "ESCALATION") {
    if (!ESCALATION_RE.test(subject)) throw new Error(`bad escalation subject: ${subject}`);
  } else if (!SUBJECT_RE.test(subject)) {
    throw new Error(`subject must start with the invite ID: ${subject}`);
  }
}

type Db = Pick<PoolClient, "query">;

export async function queueOut(
  db: Db,
  m: {
    runId: string;
    invitationId: string;
    kind: string;
    to: string;
    subject: string;
    body: string;
    html?: string;
    fee?: number;
    attachPdf?: "OFFER" | "CONFIRMED";
    terms?: Terms;
  },
): Promise<string | null> {
  assertSubject(m.kind, m.subject);
  const r = await db.query(
    `INSERT INTO messages (run_id, invitation_id, direction, kind, to_email, subject, body_raw, body_clean, body_html, fee, attach_pdf, attach_terms, send_state, next_attempt_at)
     VALUES ($1,$2,'out',$3,$4,$5,$6,$6,$7,$8,$9,$10,'queued', now())
     ON CONFLICT (invitation_id, kind) WHERE direction='out' AND invitation_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [m.runId, m.invitationId, m.kind, m.to.toLowerCase(), m.subject, m.body, m.html ?? null, m.fee ?? null, m.attachPdf ?? null, m.attachPdf && m.terms ? JSON.stringify(m.terms) : null],
  );
  return r.rows[0]?.id ?? null;
}

export async function queueSummary(db: Db, runId: string, managerEmail: string, subject: string, body: string): Promise<boolean> {
  assertSubject("SUMMARY", subject);
  const r = await db.query(
    `INSERT INTO summary_sends (run_id, manager_email, subject, body, next_attempt_at)
     VALUES ($1,$2,$3,$4, now()) ON CONFLICT (run_id, manager_email) DO NOTHING RETURNING run_id`,
    [runId, managerEmail.toLowerCase(), subject, body],
  );
  return r.rowCount === 1;
}

type Attachment = { filename: string; content: string; content_id?: string; content_type?: string };
type SendArgs = {
  id: string;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  replyTo?: string | null;
  attachments?: Attachment[];
  attempt: number;
  inReplyTo?: string | null;
};
type SendResult =
  | { ok: true; providerId: string; threadId?: string; rfcMessageId?: string }
  | { ok: false; retry: boolean; error: string; waiting?: boolean };

/** Turn a Gmail API failure into: retry later, or give up. */
function classify(status: number, reason: string | undefined, error: string): { retry: boolean; error: string } {
  const e = `${status} ${reason ?? ""} ${error}`.trim();
  if (status === 429 || status >= 500 || status === 0) return { retry: true, error: e };
  if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded" || reason === "dailyLimitExceeded" || /quota|limit/i.test(error)) return { retry: true, error: e };
  return { retry: false, error: e };
}

async function sendViaGmail(a: SendArgs): Promise<SendResult> {
  const c = cfg();
  const to = c.devRedirectTo || a.to;
  if (c.emailMode === "dry") return { ok: true, providerId: `dry-${a.id}` };
  const tok = await getAccessToken();
  if (!tok.ok) return { ok: false, retry: true, waiting: true, error: tok.error }; // hold the email until Google is connected
  const domain = tok.email.split("@")[1] || "gmail.com";
  const rfcId = `glowleaf.${a.id}@${domain}`;

  // A retry might follow a send that actually went through (crash before we recorded it). Look first.
  if (a.attempt > 1) {
    const prev = (await findSentByRfcId(rfcId)) ?? (await findSentBySubject(to, a.subject));
    if (prev) return { ok: true, providerId: prev.id, threadId: prev.threadId, rfcMessageId: rfcId };
  }

  // In test mode every email is redirected to one inbox; say who it would really have gone to.
  const redirected = !!c.devRedirectTo && c.devRedirectTo !== a.to.toLowerCase();
  const text = redirected ? `${a.text}\n\n-----\n[TEST MODE] This email would have gone to: ${a.to}` : a.text;
  const html = a.html
    ? a.html.replace(
        TEST_NOTE_MARKER,
        redirected
          ? `<div style="max-width:560px;margin:12px auto 24px;padding:10px 14px;border-radius:12px;background:#fff6dc;font:12px/1.5 Arial,sans-serif;color:#5c4a00;"><b>TEST MODE</b> &middot; this email would have gone to <b>${esc(a.to)}</b></div>`
          : "",
      )
    : undefined;
  const parts: MimePart[] = (a.attachments ?? []).map((x) => ({ filename: x.filename, contentType: x.content_type ?? "application/octet-stream", base64: x.content, cid: x.content_id }));
  let raw: string;
  try {
    raw = buildMime({
      fromName: c.senderName,
      fromEmail: tok.email,
      to,
      subject: a.subject,
      text,
      html,
      replyTo: a.replyTo,
      messageId: rfcId,
      inReplyTo: a.inReplyTo,
      references: a.inReplyTo ? [a.inReplyTo] : undefined,
      inline: parts.filter((p) => p.cid),
      attachments: parts.filter((p) => !p.cid),
      headers: { "X-GlowLeaf-Message": a.id },
    });
  } catch (e) {
    return { ok: false, retry: false, error: `invalid email: ${(e as Error).message}` };
  }
  const r = await sendRaw(toBase64Url(raw));
  if (!r.ok) {
    if (r.reason === "auth" || r.reason === "not_connected") return { ok: false, retry: true, waiting: true, error: r.error };
    return { ok: false, ...classify(r.status, r.reason, r.error) };
  }
  // Gmail may rewrite the Message-ID, so read back the real one: replies reference it.
  let rfc = rfcId;
  const meta = await getMessage(r.data.id, "metadata");
  if (meta.ok) rfc = (meta.data.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value ?? rfcId).replace(/[<>\s]/g, "");
  return { ok: true, providerId: r.data.id, threadId: r.data.threadId, rfcMessageId: rfc };
}

/** The private reply address: the connected account with a "+tag" (Gmail delivers it to the same inbox). */
export function replyToFor(inviteCode: string, token: string): string | null {
  const acct = (globalThis as { __glAccount?: string }).__glAccount;
  if (!acct || !acct.includes("@")) return null;
  const [local, domain] = acct.split("@");
  return `${local}+${inviteCode.toLowerCase()}.${token}@${domain}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Send due queued/failed messages. Safe to call concurrently (rows are claimed). */
export async function flushOutbox(limit = 25): Promise<{ sent: number; failed: number; dead: number }> {
  await ensureSettings();
  const stats = { sent: 0, failed: 0, dead: 0 };
  const claimed = await query(
    `UPDATE messages SET send_attempts = send_attempts + 1, next_attempt_at = now() + interval '3 minutes'
     WHERE id IN (
       SELECT m.id FROM messages m
       WHERE m.direction='out' AND m.send_state IN ('queued','failed') AND m.send_attempts < $1
         AND (m.next_attempt_at IS NULL OR m.next_attempt_at <= now())
       ORDER BY m.created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
     RETURNING id, kind, invitation_id, to_email, subject, body_raw, body_html, fee, attach_pdf, attach_terms, created_at, send_attempts`,
    [MAX_ATTEMPTS, limit],
  );
  for (const m of claimed.rows) {
    // Guards evaluated at the last possible moment.
    let replyTo: string | null = null;
    if (m.kind !== "ESCALATION") {
      const g = await query(
        `SELECT i.opted_out, i.invite_code, i.token, i.status, i.stage, i.manager_email, r.status AS run_status,
                EXISTS (SELECT 1 FROM suppressions s WHERE s.email = lower($2)) AS suppressed
         FROM invitations i JOIN runs r ON r.id = i.run_id WHERE i.id = $1`,
        [m.invitation_id, m.to_email],
      );
      const row = g.rows[0];
      if (!row || row.opted_out || row.suppressed || row.run_status === "REJECTED") {
        await query(`UPDATE messages SET send_state='dead', send_error=$2 WHERE id=$1`, [m.id, row?.opted_out || row?.suppressed ? "creator opted out: never emailed" : "run rejected"]);
        stats.dead++;
        continue;
      }
      // A queued reminder must not go out if the creator replied in the meantime.
      if (m.kind === "REMINDER" && !(row.status === "AWAITING" && row.stage === "REMINDER_SENT")) {
        await query(`UPDATE messages SET send_state='dead', send_error='creator replied before the reminder was sent' WHERE id=$1`, [m.id]);
        stats.dead++;
        continue;
      }
      replyTo = /^MANAGER_\d+$/.test(m.kind) ? row.manager_email : replyToFor(row.invite_code, row.token);
    }
    // The designed email carries the logo inline; offers and confirmations carry the PDF agreement.
    const attachments: Attachment[] = [];
    if (m.body_html) attachments.push({ filename: "glowleaf-logo.png", content: LEAF_PNG_BASE64, content_id: LOGO_CID, content_type: "image/png" });
    if (m.attach_pdf) {
      try {
        const data = await contractForMessage(m);
        const pdf = await buildContractPdf(data);
        attachments.push({ filename: `GlowLeaf-Agreement-${data.inviteCode}${m.attach_pdf === "CONFIRMED" ? "-confirmed" : ""}.pdf`, content: pdf.toString("base64"), content_type: "application/pdf" });
      } catch (e) {
        // never send an offer without its agreement: retry later
        const exhausted = m.send_attempts >= MAX_ATTEMPTS;
        await query(`UPDATE messages SET send_state=$2, send_error=$3 WHERE id=$1`, [m.id, exhausted ? "dead" : "failed", `contract build failed: ${(e as Error).message}`]);
        exhausted ? stats.dead++ : stats.failed++;
        continue;
      }
    }
    // Follow-ups sit under the same conversation in the creator's mail app.
    let inReplyTo: string | null = null;
    if (m.invitation_id && m.kind !== "ESCALATION") {
      const prev = await query(`SELECT rfc_message_id FROM messages WHERE invitation_id=$1 AND direction='out' AND send_state='sent' AND rfc_message_id IS NOT NULL AND kind <> 'ESCALATION' ORDER BY created_at DESC LIMIT 1`, [m.invitation_id]);
      inReplyTo = prev.rows[0]?.rfc_message_id ?? null;
    }
    const res = await sendViaGmail({ id: m.id, to: m.to_email, subject: m.subject, text: m.body_raw, html: m.body_html, replyTo, attachments, attempt: m.send_attempts, inReplyTo });
    if (!res.ok && res.waiting) {
      // Google isn't connected (or needs reconnecting): hold the email, don't burn an attempt.
      await query(`UPDATE messages SET send_state='queued', send_attempts=GREATEST(send_attempts-1,0), send_error=$2, next_attempt_at = now() + interval '60 seconds' WHERE id=$1`, [m.id, res.error]);
      stats.failed++;
      continue;
    }
    if (res.ok) {
      await query(`UPDATE messages SET send_state='sent', provider_id=$2, thread_id=$3, rfc_message_id=COALESCE($4, rfc_message_id), send_error=NULL WHERE id=$1`, [m.id, res.providerId, res.threadId ?? null, res.rfcMessageId ?? null]);
      stats.sent++;
      if (m.kind === "OPENER") {
        // The offer is out: start the reminder clock (bounded by the run deadline).
        await query(
          `UPDATE invitations i SET status='AWAITING', stage='OFFER_SENT', next_action_kind='REMINDER', last_activity_at=now(),
             next_action_at = LEAST(now() + ($2 || ' seconds')::interval, r.deadline_at)
           FROM runs r WHERE r.id=i.run_id AND i.id=$1 AND i.status='QUEUED'`,
          [m.invitation_id, String(cfg().timers.reminderSeconds)],
        );
      }
    } else {
      const exhausted = !res.retry || m.send_attempts >= MAX_ATTEMPTS;
      const backoff = Math.min(30 * 2 ** (m.send_attempts - 1), 600);
      await query(
        `UPDATE messages SET send_state=$2, send_error=$3, next_attempt_at = now() + ($4 || ' seconds')::interval WHERE id=$1`,
        [m.id, exhausted ? "dead" : "failed", res.error, String(backoff)],
      );
      exhausted ? stats.dead++ : stats.failed++;
      if (exhausted && m.kind === "OPENER") {
        // We could not reach the creator at all: account for them instead of waiting for nothing.
        await query(
          `UPDATE invitations SET status='NO_RESPONSE', stage=NULL, bounced=true, next_action_at=NULL, next_action_kind=NULL, last_activity_at=now(),
             outcome_reason=$2
           WHERE id=$1 AND status='QUEUED'`,
          [m.invitation_id, `GlowLeaf could not send the first email to this creator. ${plainSendError(res.error) ?? ""}`.trim()],
        );
      }
    }
    await sleep(200); // stay well under Gmail's per-second limits
  }

  // Summaries (separate table, same protocol)
  const sums = await query(
    `UPDATE summary_sends SET send_attempts = send_attempts + 1, next_attempt_at = now() + interval '3 minutes'
     WHERE (run_id, manager_email) IN (
       SELECT run_id, manager_email FROM summary_sends
       WHERE send_state IN ('queued','failed') AND send_attempts < $1 AND (next_attempt_at IS NULL OR next_attempt_at <= now())
       FOR UPDATE SKIP LOCKED)
     RETURNING run_id, manager_email, subject, body, send_attempts`,
    [MAX_ATTEMPTS],
  );
  for (const s of sums.rows) {
    const res = await sendViaGmail({ id: `summary-${s.run_id}-${s.manager_email}`.replace(/[^a-z0-9-]/gi, "_"), to: s.manager_email, subject: s.subject, text: s.body, attempt: s.send_attempts });
    if (!res.ok && res.waiting) {
      await query(`UPDATE summary_sends SET send_state='queued', send_attempts=GREATEST(send_attempts-1,0), send_error=$3, next_attempt_at = now() + interval '60 seconds' WHERE run_id=$1 AND manager_email=$2`, [s.run_id, s.manager_email, res.error]);
      stats.failed++;
      continue;
    }
    if (res.ok) {
      await query(`UPDATE summary_sends SET send_state='sent', provider_id=$3, sent_at=now(), send_error=NULL WHERE run_id=$1 AND manager_email=$2`, [s.run_id, s.manager_email, res.providerId]);
      stats.sent++;
    } else {
      const exhausted = !res.retry || s.send_attempts >= MAX_ATTEMPTS;
      await query(`UPDATE summary_sends SET send_state=$3, send_error=$4 WHERE run_id=$1 AND manager_email=$2`, [s.run_id, s.manager_email, exhausted ? "dead" : "failed", res.error]);
      exhausted ? stats.dead++ : stats.failed++;
    }
    await sleep(200);
  }
  void pool;
  return stats;
}
