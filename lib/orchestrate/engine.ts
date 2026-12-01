// The orchestrator: create runs, ingest + process replies, run timers, finalize summaries.
// Every state change happens inside a transaction with the invitation row locked.

import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { cfg } from "../config.ts";
import { kvGet, kvSet, query, tx } from "../db.ts";
import { getMessage, listMessages, parseGmailMessage } from "../google/gmail.ts";
import { googleConfigured, loadConnection } from "../google/oauth.ts";
import { decideReply, isTerminal, type Facts, type OutKind, type Outcome, type Status } from "../domain/decide.ts";
import { buildReading } from "../domain/reading.ts";
import { bareEmail, hasOptOut, looksLikeAutoReply, looksLikeBounceSender, stripQuoted } from "../domain/text.ts";
import type { Parsed } from "../excel/validate.ts";
import { classifyReply } from "../llm/classify.ts";
import { ensureSettings } from "../settings.ts";
import { flushOutbox, queueOut, queueSummary, replyToFor } from "../mail/send.ts";
import { PDF_FOR, renderCreatorEmail, renderEscalation, renderSummary, summaryLine, type CreatorKind, type TplCtx } from "../mail/templates.ts";
import { writeCopyBatch } from "../llm/copywriter.ts";
import { plainOutcome, plainSilence, REASON_BOUNCED, REASON_SUPPRESSED } from "../domain/plain.ts";

const token = () => randomBytes(8).toString("hex").slice(0, 10).replace(/[^a-z0-9]/g, "a");

/* ------------------------------------------------------------------ create run */

export type CreateRunResult =
  | { ok: true; runId: string }
  | { ok: false; kind: "duplicate"; runId: string }
  | { ok: false; kind: "overlap"; emails: string[] };

export async function createRun(p: Parsed, fileName: string, sha: string): Promise<CreateRunResult> {
  await ensureSettings();
  const t = cfg().timers;
  const terms = cfg().contract;
  // The email-writer agent drafts each creator's personal lines BEFORE the transaction (it may call an AI).
  const copies = await writeCopyBatch(
    p.invitations.map((iv) => {
      const cr = p.creators.find((x) => x.code.toLowerCase() === iv.creatorCode.toLowerCase())!;
      return { creatorName: cr.name, niche: cr.niche, product: iv.product, inviteCode: iv.inviteCode };
    }),
  );
  try {
    return await tx(async (c) => {
      const emails = p.creators.map((x) => x.email);
      const overlap = await c.query(
        `SELECT DISTINCT cr.email FROM creators cr JOIN invitations i ON i.creator_id = cr.id JOIN runs r ON r.id = i.run_id
         WHERE r.status='ACTIVE' AND i.status IN ('QUEUED','AWAITING') AND lower(cr.email) = ANY($1)`,
        [emails],
      );
      if (overlap.rowCount) return { ok: false as const, kind: "overlap" as const, emails: overlap.rows.map((r) => r.email) };

      const run = await c.query(
        `INSERT INTO runs (campaign, file_name, file_sha256, status, deadline_at)
         VALUES ($1,$2,$3,'ACTIVE', now() + ($4 || ' seconds')::interval) RETURNING id`,
        [p.campaign, fileName, sha, String(t.deadlineSeconds)],
      );
      const runId: string = run.rows[0].id;
      const cid = new Map<string, string>();
      for (const cr of p.creators) {
        const r = await c.query(
          `INSERT INTO creators (run_id, code, name, email, niche, standard_fee, max_fee) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [runId, cr.code, cr.name, cr.email, cr.niche, cr.standardFee, cr.maxFee],
        );
        cid.set(cr.code.toLowerCase(), r.rows[0].id);
      }
      const sup = await c.query(`SELECT email FROM suppressions WHERE email = ANY($1)`, [emails]);
      const suppressed = new Set(sup.rows.map((r) => r.email));
      for (const [idx, iv] of p.invitations.entries()) {
        const cr = p.creators.find((x) => x.code.toLowerCase() === iv.creatorCode.toLowerCase())!;
        const isSuppressed = suppressed.has(cr.email);
        const tok = token();
        const copy = copies[idx];
        const r = await c.query(
          `INSERT INTO invitations (run_id, creator_id, invite_code, campaign, product, deliverable, post_deadline, manager_email, token, status, current_fee, opted_out, outcome_reason, copy)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [runId, cid.get(cr.code.toLowerCase()), iv.inviteCode, iv.campaign, iv.product, iv.deliverable, iv.postDeadline, iv.managerEmail, tok, isSuppressed ? "DECLINED" : "QUEUED", cr.standardFee, isSuppressed, isSuppressed ? REASON_SUPPRESSED : null, JSON.stringify(copy)],
        );
        if (!isSuppressed) {
          const email = renderCreatorEmail("OPENER", {
            inviteCode: iv.inviteCode,
            creatorName: cr.name,
            creatorEmail: cr.email,
            product: iv.product,
            deliverable: iv.deliverable,
            postDeadline: iv.postDeadline,
            niche: cr.niche,
            managerEmail: iv.managerEmail,
            fee: cr.standardFee,
            replyTo: replyToFor(iv.inviteCode, tok),
            copy,
            terms,
          });
          await queueOut(c, { runId, invitationId: r.rows[0].id, kind: "OPENER", to: cr.email, subject: email.subject, body: email.text, html: email.html, fee: cr.standardFee, attachPdf: PDF_FOR.OPENER, terms });
        }
      }
      return { ok: true as const, runId };
    });
  } catch (e: any) {
    if (e?.code === "23505" && /runs_one_live_per_file/.test(String(e.constraint ?? e.message))) {
      const r = await query(`SELECT id FROM runs WHERE file_sha256=$1 AND status <> 'REJECTED' ORDER BY uploaded_at DESC LIMIT 1`, [sha]);
      return { ok: false, kind: "duplicate", runId: r.rows[0]?.id };
    }
    throw e;
  }
}

export async function recordRejectedRun(errors: unknown, fileName: string, sha: string): Promise<string> {
  await ensureSettings();
  const t = cfg().timers;
  const r = await query(
    `INSERT INTO runs (campaign, file_name, file_sha256, status, deadline_at, validation_errors)
     VALUES ('(rejected file)', $1, $2, 'REJECTED', now() + ($3 || ' seconds')::interval, $4) RETURNING id`,
    [fileName, sha, String(t.deadlineSeconds), JSON.stringify(errors)],
  );
  return r.rows[0].id;
}

/* ------------------------------------------------------------------ timers */

function followupAt(deadline: Date): Date {
  const t = cfg().timers;
  const wait = Math.max(t.finalSeconds - t.reminderSeconds, 30);
  return new Date(Math.min(Date.now() + wait * 1000, deadline.getTime()));
}
function finalAt(uploaded: Date, deadline: Date): Date {
  const t = cfg().timers;
  return new Date(Math.min(Math.max(uploaded.getTime() + t.finalSeconds * 1000, Date.now() + 30_000), deadline.getTime()));
}

/* ------------------------------------------------------------------ inbound */

export type InboundEmail = {
  providerId: string;
  fromEmail: string;
  toAddrs: string[];
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  rfcMessageId?: string;
  inReplyTo?: string;
  references?: string[];
  threadId?: string;
  /** false = mail that matches nothing of ours is dropped, never stored (it is someone's private inbox). */
  storeUnmatched?: boolean;
};

const stripHtml = (h: string) =>
  h.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ");

async function matchInvitation(e: InboundEmail): Promise<{ invitationId: string | null; by: string | null; mismatch: boolean }> {
  // 1. the private token in the address ("you+inv-001.k7f3q9x2ab@gmail.com"): deterministic, survives subject edits
  for (const a of e.toAddrs) {
    const local = bareEmail(a).split("@")[0] || "";
    const tag = local.includes("+") ? local.split("+").slice(1).join("+") : local;
    const tok = tag.split(".").pop() || "";
    if (/^[a-z0-9]{8,12}$/.test(tok)) {
      const r = await query(`SELECT i.id, lower(cr.email) AS email FROM invitations i JOIN creators cr ON cr.id=i.creator_id WHERE i.token=$1`, [tok]);
      if (r.rows[0]) return { invitationId: r.rows[0].id, by: "token", mismatch: r.rows[0].email !== e.fromEmail };
    }
  }
  // 2. In-Reply-To / References against the Message-IDs of emails we sent
  const refs = [e.inReplyTo, ...(e.references ?? [])].filter(Boolean).map((x) => String(x).replace(/[<>\s]/g, ""));
  if (refs.length) {
    const r = await query(`SELECT invitation_id FROM messages WHERE direction='out' AND rfc_message_id = ANY($1) AND invitation_id IS NOT NULL LIMIT 1`, [refs]);
    if (r.rows[0]) return { invitationId: r.rows[0].invitation_id, by: "header", mismatch: false };
  }
  // 3. the Gmail conversation one of our emails started
  if (e.threadId) {
    const r = await query(`SELECT invitation_id FROM messages WHERE thread_id=$1 AND direction='out' AND invitation_id IS NOT NULL LIMIT 1`, [e.threadId]);
    if (r.rows[0]) return { invitationId: r.rows[0].invitation_id, by: "thread", mismatch: false };
  }
  // 4. [INV-xxx] in the subject AND the sender is that invitation's creator, exactly one candidate
  const m = /\[(INV-[A-Za-z0-9_-]+)\]/i.exec(e.subject);
  if (m) {
    const r = await query(
      `SELECT i.id FROM invitations i JOIN creators cr ON cr.id=i.creator_id JOIN runs ru ON ru.id=i.run_id
       WHERE upper(i.invite_code)=upper($1) AND lower(cr.email)=$2 ORDER BY ru.uploaded_at DESC LIMIT 2`,
      [m[1], e.fromEmail],
    );
    if (r.rowCount === 1) return { invitationId: r.rows[0].id, by: "subject", mismatch: false };
  }
  return { invitationId: null, by: null, mismatch: false };
}

export async function ingestInbound(e: InboundEmail): Promise<{ id: string | null; duplicate: boolean; skipped?: boolean }> {
  e.fromEmail = bareEmail(e.fromEmail);
  const raw = (e.text && e.text.trim()) || (e.html ? stripHtml(e.html) : "");
  const stripped = stripQuoted(raw);
  const clean = (stripped.clean || (stripped.stripped ? "" : raw)).slice(0, 4000).trim();
  if (e.rfcMessageId) {
    const dup = await query(`SELECT id FROM messages WHERE direction='in' AND rfc_message_id=$1 LIMIT 1`, [e.rfcMessageId]);
    if (dup.rowCount) return { id: dup.rows[0].id, duplicate: true };
  }
  const flags: string[] = [];
  if (looksLikeAutoReply(e.headers, e.subject, clean) || looksLikeBounceSender(e.fromEmail)) flags.push("auto_reply");
  const match = await matchInvitation(e);
  if (!match.invitationId && e.storeUnmatched === false) return { id: null, duplicate: false, skipped: true }; // not ours: ignore, do not store
  if (match.mismatch) flags.push("sender_mismatch");
  if (!match.invitationId) flags.push("unmatched");
  if (!clean) flags.push("empty");
  const runId = match.invitationId ? (await query(`SELECT run_id FROM invitations WHERE id=$1`, [match.invitationId])).rows[0]?.run_id : null;
  const ins = await query(
    `INSERT INTO messages (run_id, invitation_id, direction, kind, from_email, to_email, subject, body_raw, body_clean, rfc_message_id, in_reply_to, provider_id, matched_by, flags, process_state, thread_id)
     VALUES ($1,$2,'in','REPLY',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (provider_id) WHERE direction='in' AND provider_id IS NOT NULL DO NOTHING RETURNING id`,
    [runId, match.invitationId, e.fromEmail, e.toAddrs[0] ?? null, e.subject, raw.slice(0, 20000), clean, e.rfcMessageId ?? null, e.inReplyTo ?? null, e.providerId, match.by, flags, match.invitationId ? "pending" : "done", e.threadId ?? null],
  );
  if (!ins.rowCount) return { id: null, duplicate: true };
  // A delivery failure notice (not a "delayed" one) means we cannot reach this creator at all.
  if (match.invitationId && looksLikeBounceSender(e.fromEmail) && !/\(delay|delayed/i.test(e.subject)) await bounceInvitation(match.invitationId);
  // An opt-out from a known creator must be honoured even if we could not match the thread.
  if (!match.invitationId && hasOptOut(clean)) {
    const known = await query(`SELECT 1 FROM creators WHERE lower(email)=$1 LIMIT 1`, [e.fromEmail]);
    if (known.rowCount) await query(`INSERT INTO suppressions(email) VALUES ($1) ON CONFLICT DO NOTHING`, [e.fromEmail]);
  }
  return { id: ins.rows[0].id, duplicate: false };
}

async function loadInvitation(c: PoolClient, id: string) {
  const r = await c.query(
    `SELECT i.*, cr.name AS creator_name, cr.email AS creator_email, cr.niche, cr.standard_fee, cr.max_fee,
            ru.uploaded_at, ru.deadline_at, ru.status AS run_status
     FROM invitations i JOIN creators cr ON cr.id=i.creator_id JOIN runs ru ON ru.id=i.run_id
     WHERE i.id=$1 FOR UPDATE OF i`,
    [id],
  );
  return r.rows[0];
}

const ctxOf = (inv: any, extra: Partial<TplCtx> = {}): TplCtx => ({
  inviteCode: inv.invite_code,
  creatorName: inv.creator_name,
  creatorEmail: inv.creator_email,
  product: inv.product,
  deliverable: inv.deliverable,
  postDeadline: inv.post_deadline,
  niche: inv.niche ?? undefined,
  managerEmail: inv.manager_email,
  replyTo: replyToFor(inv.invite_code, inv.token),
  copy: inv.copy ?? undefined,
  terms: cfg().contract,
  ...extra,
});

async function applyOutcome(c: PoolClient, inv: any, out: Outcome, quote: string) {
  const becameTerminal = isTerminal(out.status as Status);
  let nextAt: Date | null = null;
  let nextKind: string | null = null;
  if (!becameTerminal) {
    if (out.status === "AWAITING" && inv.status === "AWAITING" && out.stage === inv.stage && out.send.length === 0) {
      // nothing changed (e.g. ignored auto-reply): keep the existing timer
      nextAt = inv.next_action_at;
      nextKind = inv.next_action_kind;
    } else {
      nextAt = followupAt(new Date(inv.deadline_at));
      nextKind = "FINAL";
    }
  }
  const esc = out.escalate;
  await c.query(
    `UPDATE invitations SET status=$2, stage=$3, current_fee=$4, agreed_fee=COALESCE($5, agreed_fee), counter_sent=$6,
       clarification_count=$7, opted_out=$8, next_action_at=$9, next_action_kind=$10,
       escalation_reason=COALESCE($11, escalation_reason), escalation_quote=COALESCE($12, escalation_quote), last_activity_at=now(),
       outcome_reason=COALESCE($13, outcome_reason), watch=COALESCE($14::jsonb, watch)
     WHERE id=$1`,
    [inv.id, out.status, out.stage, out.currentFee, out.agreedFee, out.counterSent, out.clarificationCount, out.optedOut, nextAt, nextKind, esc?.reason ?? null, esc ? quote.slice(0, 600) : null, plainReason(out, inv), out.watch && out.watch.level !== "none" ? JSON.stringify(out.watch) : null],
  );
  if (out.optedOut) {
    await c.query(`INSERT INTO suppressions(email) VALUES ($1) ON CONFLICT DO NOTHING`, [String(inv.creator_email).toLowerCase()]);
    await c.query(`UPDATE messages SET send_state='dead', send_error='creator opted out' WHERE invitation_id=$1 AND direction='out' AND send_state IN ('queued','failed') AND kind <> 'ESCALATION'`, [inv.id]);
    // zero emails to this creator, ever; only the manager's alert (threats / strong anger) may still go out
    out = { ...out, send: out.send.filter((x) => x.kind === "ESCALATION") };
  }
  for (const s of out.send) {
    if (s.kind === "ESCALATION") {
      const e = renderEscalation(ctxOf(inv, { reason: esc?.reason ?? "needs your decision", quote, fee: inv.current_fee, notices: (out.watch?.signals ?? []).filter((x) => x.level !== "info").map((x) => `${x.label}${x.quote ? `: “${x.quote}”` : ""}`) }));
      await queueOut(c, { runId: inv.run_id, invitationId: inv.id, kind: "ESCALATION", to: inv.manager_email, subject: e.subject, body: e.text, html: e.html });
    } else {
      const fee = s.fee ?? out.currentFee;
      const kind = s.kind as Exclude<OutKind, "ESCALATION"> as CreatorKind;
      const e = renderCreatorEmail(kind, ctxOf(inv, { fee }));
      await queueOut(c, { runId: inv.run_id, invitationId: inv.id, kind: s.kind, to: inv.creator_email, subject: e.subject, body: e.text, html: e.html, fee, attachPdf: PDF_FOR[kind], terms: cfg().contract });
    }
  }
}

function plainReason(out: Outcome, inv: any): string | null {
  const facts: Facts = {
    sensitivity: cfg().evalSensitivity,
    status: inv.status,
    stage: inv.stage,
    standard: inv.standard_fee,
    max: inv.max_fee,
    currentFee: inv.current_fee,
    counterSent: inv.counter_sent,
    clarificationCount: inv.clarification_count,
    optedOut: inv.opted_out,
    sent: [],
  };
  return plainOutcome(out, facts);
}

export async function processInbound(messageId: string): Promise<void> {
  await ensureSettings();
  const m = (await query(`SELECT * FROM messages WHERE id=$1 AND direction='in'`, [messageId])).rows[0];
  if (!m || m.process_state === "done" || !m.invitation_id) return;
  const clean: string = m.body_clean || m.body_raw || "";
  const autoReply = (m.flags as string[]).includes("auto_reply");
  const cls = autoReply || !clean.trim() ? { ai: { intent: "UNCLEAR" as const, confidence: 0.3 }, by: "keywords" as const, raw: { skipped: autoReply ? "auto-reply" : "empty" } } : await classifyReply(clean);
  try {
    await tx(async (c) => {
      const mm = (await c.query(`SELECT process_state FROM messages WHERE id=$1 FOR UPDATE`, [messageId])).rows[0];
      if (!mm || mm.process_state === "done") return;
      const inv = await loadInvitation(c, m.invitation_id);
      if (!inv) return;
      const sent = (await c.query(`SELECT kind FROM messages WHERE invitation_id=$1 AND direction='out'`, [inv.id])).rows.map((r) => r.kind as OutKind);
      const facts: Facts = {
        sensitivity: cfg().evalSensitivity,
        status: inv.status,
        stage: inv.stage,
        standard: inv.standard_fee,
        max: inv.max_fee,
        currentFee: inv.current_fee,
        counterSent: inv.counter_sent,
        clarificationCount: inv.clarification_count,
        optedOut: inv.opted_out,
        sent,
      };
      const reading = buildReading(clean, cls.ai, autoReply || !clean.trim() && true);
      // an empty / attachment-only reply is "unclear", not a yes
      const out = decideReply(facts, !clean.trim() && !autoReply ? { ...reading, autoReply: false, lowConfidence: true } : reading);
      await applyOutcome(c, inv, out, reading.quote || clean);
      await c.query(
        `INSERT INTO decisions (message_id, invitation_id, intent, amount, rule, cap_check, classified_by, llm_raw, evaluation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (message_id) DO NOTHING`,
        [messageId, inv.id, out.intentLabel, out.amount, out.rule, out.capCheck ? JSON.stringify(out.capCheck) : null, cls.by, JSON.stringify(cls.raw ?? null), JSON.stringify(reading.evaluation ?? null)],
      );
      const flags = [...new Set([...(m.flags as string[]), ...out.flags])];
      await c.query(`UPDATE messages SET process_state='done', flags=$2 WHERE id=$1`, [messageId, flags]);
    });
  } catch (e) {
    await query(`UPDATE messages SET process_state='failed' WHERE id=$1`, [messageId]);
    throw e;
  }
}

/* ------------------------------------------------------------------ pull replies from Gmail */

/**
 * Read the manager's Gmail inbox for creators' replies. Privacy first: only mail that matches something of
 * ours (our private reply address, a Message-ID we sent, a conversation we started, or an [INV-xxx] subject)
 * is ever stored. Everything else in the inbox is ignored and never saved.
 */
export async function pollGmail(): Promise<number> {
  if (!googleConfigured()) return 0;
  const conn = await loadConnection();
  if (!conn || conn.problem || !conn.refreshToken) return 0;
  const nowS = Math.floor(Date.now() / 1000);
  const cursorRaw = await kvGet("gmail_after");
  const after = cursorRaw ? Number(cursorRaw) : nowS - 3 * 24 * 3600; // first time: look back 3 days
  const q = `in:inbox -from:me after:${after}`;

  const found: Array<{ id: string; threadId: string }> = [];
  let page: string | undefined;
  for (let i = 0; i < 3; i++) {
    const r = await listMessages(q, page);
    if (!r.ok) return 0;
    found.push(...(r.data.messages ?? []));
    page = r.data.nextPageToken;
    if (!page) break;
  }
  let irrelevant = new Set<string>();
  try {
    irrelevant = new Set(JSON.parse((await kvGet("gmail_seen")) ?? "[]"));
  } catch {}
  const have = found.length ? new Set((await query(`SELECT provider_id FROM messages WHERE direction='in' AND provider_id = ANY($1)`, [found.map((x) => x.id)])).rows.map((r) => r.provider_id)) : new Set<string>();

  let n = 0;
  let failed = false;
  let newest = 0;
  for (const item of [...found].reverse()) {
    if (have.has(item.id) || irrelevant.has(item.id)) continue;
    const g = await getMessage(item.id, "full");
    if (!g.ok) {
      failed = true;
      continue;
    }
    const mail = parseGmailMessage(g.data);
    newest = Math.max(newest, mail.internalDate);
    try {
      const res = await ingestInbound({
        providerId: mail.id,
        fromEmail: mail.from,
        toAddrs: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html || undefined,
        headers: mail.headers,
        rfcMessageId: mail.messageId || undefined,
        inReplyTo: mail.inReplyTo || undefined,
        references: mail.references,
        threadId: mail.threadId,
        storeUnmatched: /\[INV-/i.test(mail.subject),
      });
      if (res.skipped) irrelevant.add(item.id);
      else if (res.id && !res.duplicate) {
        await processInbound(res.id);
        n++;
      }
    } catch {
      failed = true; // retried on the next poll
    }
  }
  if (!failed) {
    // keep a 5-minute overlap so a message Gmail indexes late is never missed
    const next = Math.max(after, (newest ? Math.floor(newest / 1000) : nowS) - 300);
    await kvSet("gmail_after", String(next));
  }
  await kvSet("gmail_seen", JSON.stringify([...irrelevant].slice(-300)));
  return n;
}

export async function attachInbound(inboundId: string, invitationId: string): Promise<void> {
  const inv = await query(`SELECT run_id FROM invitations WHERE id=$1`, [invitationId]);
  if (!inv.rowCount) throw new Error("invitation not found");
  await query(
    `UPDATE messages SET invitation_id=$2, run_id=$3, matched_by='manual', process_state='pending', flags = array_remove(flags,'unmatched') WHERE id=$1 AND direction='in' AND invitation_id IS NULL`,
    [inboundId, invitationId, inv.rows[0].run_id],
  );
  await processInbound(inboundId);
  await flushOutbox();
}

export async function bounceInvitation(invitationId: string): Promise<void> {
  await tx(async (c) => {
    const inv = await loadInvitation(c, invitationId);
    if (!inv || isTerminal(inv.status)) return;
    await c.query(`UPDATE invitations SET status='NO_RESPONSE', stage=NULL, bounced=true, next_action_at=NULL, next_action_kind=NULL, last_activity_at=now(), outcome_reason=$2 WHERE id=$1`, [inv.id, REASON_BOUNCED]);
  });
}

/* ------------------------------------------------------------------ tick */

export async function tick(): Promise<Record<string, number>> {
  await ensureSettings(true);
  const stats: Record<string, number> = { sent: 0, failed: 0, dead: 0, replies: 0, reminders: 0, noResponse: 0, summaries: 0, completed: 0 };
  try {
    stats.inbound = await pollGmail(); // creators' replies, read from the connected Gmail inbox
  } catch {
    stats.inbound = 0;
  }
  const f1 = await flushOutbox();
  Object.assign(stats, { sent: f1.sent, failed: f1.failed, dead: f1.dead });

  // retry any reply that was stored but not yet processed
  const pend = await query(`SELECT id FROM messages WHERE direction='in' AND process_state IN ('pending','failed') AND invitation_id IS NOT NULL ORDER BY created_at LIMIT 20`);
  for (const r of pend.rows) {
    try {
      await processInbound(r.id);
      stats.replies++;
    } catch {}
  }

  // due timers
  const due = await query(
    `SELECT i.id FROM invitations i JOIN runs r ON r.id=i.run_id
     WHERE i.status='AWAITING' AND i.next_action_at IS NOT NULL AND i.next_action_at <= now() AND r.status='ACTIVE' LIMIT 100`,
  );
  for (const d of due.rows) {
    await tx(async (c) => {
      const inv = await loadInvitation(c, d.id);
      if (!inv || inv.status !== "AWAITING" || !inv.next_action_at || new Date(inv.next_action_at) > new Date()) return;
      if (inv.next_action_kind === "REMINDER" && !inv.reminder_sent && !inv.opted_out && inv.stage === "OFFER_SENT") {
        const e = renderCreatorEmail("REMINDER", ctxOf(inv, { fee: inv.current_fee }));
        await queueOut(c, { runId: inv.run_id, invitationId: inv.id, kind: "REMINDER", to: inv.creator_email, subject: e.subject, body: e.text, html: e.html, fee: inv.current_fee });
        await c.query(
          `UPDATE invitations SET stage='REMINDER_SENT', reminder_sent=true, next_action_kind='FINAL', next_action_at=$2, last_activity_at=now() WHERE id=$1`,
          [inv.id, finalAt(new Date(inv.uploaded_at), new Date(inv.deadline_at))],
        );
        stats.reminders++;
      } else {
        await c.query(`UPDATE invitations SET status='NO_RESPONSE', stage=NULL, next_action_at=NULL, next_action_kind=NULL, last_activity_at=now(), outcome_reason=$2 WHERE id=$1`, [
          inv.id,
          plainSilence(inv.stage, { reminderSent: inv.reminder_sent, currentFee: inv.current_fee, max: inv.max_fee }, false),
        ]);
        stats.noResponse++;
      }
    });
  }

  // hard deadline: nothing may stay open past the run deadline
  const sweep = await query(
    `UPDATE invitations i SET status='NO_RESPONSE', stage=NULL, next_action_at=NULL, next_action_kind=NULL, last_activity_at=now(),
       outcome_reason = CASE i.stage
         WHEN 'COUNTER_SENT' THEN 'GlowLeaf offered the maximum and the creator never answered. The time limit for this run was reached.'
         WHEN 'CONFIRM_ASKED' THEN 'GlowLeaf asked the creator to confirm the fee and they never replied YES. The time limit for this run was reached.'
         WHEN 'CLARIFICATION_ASKED' THEN 'GlowLeaf asked one question and the creator never answered. The time limit for this run was reached.'
         ELSE 'The creator never replied before the time limit for this run was reached.' END
     FROM runs r WHERE r.id=i.run_id AND r.status='ACTIVE' AND r.deadline_at <= now() AND i.status IN ('QUEUED','AWAITING')`,
  );
  stats.noResponse += sweep.rowCount ?? 0;

  const f2 = await flushOutbox();
  stats.sent += f2.sent;
  stats.dead += f2.dead;

  await finalizeRuns(stats);
  const f3 = await flushOutbox();
  stats.sent += f3.sent;
  await finalizeRuns(stats); // marks runs COMPLETE once their summaries have actually been sent
  await kvSet("last_tick_at", new Date().toISOString());
  return stats;
}

async function finalizeRuns(stats: Record<string, number>) {
  const runs = await query(`SELECT id FROM runs WHERE status='ACTIVE'`);
  for (const r of runs.rows) {
    await tx(async (c) => {
      await c.query(`SELECT id FROM runs WHERE id=$1 FOR UPDATE`, [r.id]);
      const open = await c.query(`SELECT 1 FROM invitations WHERE run_id=$1 AND status IN ('QUEUED','AWAITING') LIMIT 1`, [r.id]);
      if (open.rowCount) return;
      // every escalation must actually have reached the manager (or be dead) before the summary
      const pendingEsc = await c.query(
        `SELECT 1 FROM messages WHERE run_id=$1 AND direction='out' AND kind='ESCALATION' AND send_state IN ('queued','failed') LIMIT 1`,
        [r.id],
      );
      if (pendingEsc.rowCount) return;
      const invs = await c.query(`SELECT invite_code, status, agreed_fee, manager_email FROM invitations WHERE run_id=$1 ORDER BY invite_code`, [r.id]);
      const byManager = new Map<string, string[]>();
      for (const i of invs.rows) {
        const lines = byManager.get(i.manager_email) ?? [];
        lines.push(summaryLine(i.invite_code, i.status, i.agreed_fee));
        byManager.set(i.manager_email, lines);
      }
      for (const [mgr, lines] of byManager) {
        const s = renderSummary(lines);
        if (await queueSummary(c, r.id, mgr, s.subject, s.text)) stats.summaries++;
      }
      const unsent = await c.query(`SELECT 1 FROM summary_sends WHERE run_id=$1 AND send_state IN ('queued','failed') LIMIT 1`, [r.id]);
      if (!unsent.rowCount) {
        await c.query(`UPDATE runs SET status='COMPLETE', completed_at=now() WHERE id=$1 AND status='ACTIVE'`, [r.id]);
        stats.completed++;
      }
    });
  }
}

/** Called after the webhook / upload so work starts immediately without waiting for the next tick. */
export async function kick() {
  try {
    await tick();
  } catch {}
}
