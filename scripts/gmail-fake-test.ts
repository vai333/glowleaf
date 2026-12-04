// End-to-end test of the Google/Gmail integration against a FAKE Google (token + Gmail API) on localhost.
// No real account is touched. Run: node --experimental-strip-types --no-warnings --env-file=.env.local scripts/gmail-fake-test.ts
import { createServer } from "node:http";
import { simpleParser } from "mailparser";

const PORT = 4601;
process.env.GOOGLE_CLIENT_ID = "fake-client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "fake-client-secret-value";
process.env.GOOGLE_API_BASE = `http://127.0.0.1:${PORT}`;
process.env.GOOGLE_TOKEN_URL = `http://127.0.0.1:${PORT}/token`;
process.env.GOOGLE_REVOKE_URL = `http://127.0.0.1:${PORT}/revoke`;
process.env.APP_SECRET = "test-app-secret";
process.env.EMAIL_MODE = "live";
process.env.DEV_REDIRECT_TO = "";
process.env.OPENROUTER_API_KEY = "";

const { validateWorkbook } = await import("../lib/excel/validate.ts");
const { buildWorkbook, CREATOR_HEADERS, INVITE_HEADERS } = await import("../lib/excel/build.ts");
const { createRun, tick } = await import("../lib/orchestrate/engine.ts");
const { sendForManager } = await import("../lib/orchestrate/manager-mail.ts");
const { saveConnection, googleStatus, dropAccessToken } = await import("../lib/google/oauth.ts");
const { query, pool } = await import("../lib/db.ts");
const { ensureSettings } = await import("../lib/settings.ts");

let pass = 0;
let fail = 0;
const check = (n: string, ok: boolean, d = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + d}`);
};
const b64u = (s: string) => Buffer.from(s, "utf8").toString("base64url");

/* ------------------------------------------------------------------ the fake Google */
type Sent = { id: string; threadId: string; raw: string; rfc: string; to: string; subject: string; inReplyTo: string };
const sent: Sent[] = [];
const inbox: any[] = [];
const fetchCount: Record<string, number> = {};
const flags = { failAfterStoreOnce: false, invalidGrant: false };
let tokens = 0;
const hdr = (raw: string, name: string) => new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t].*)*)`, "im").exec(raw)?.[1]?.replace(/\r?\n[ \t]/g, " ").trim() ?? "";

function inboxMsg(o: { id: string; threadId: string; from: string; to: string; subject: string; text: string; inReplyTo?: string; extra?: Array<[string, string]> }) {
  return {
    id: o.id,
    threadId: o.threadId,
    internalDate: String(Date.now()),
    labelIds: ["INBOX"],
    payload: {
      mimeType: "multipart/alternative",
      headers: [
        { name: "From", value: o.from },
        { name: "To", value: o.to },
        { name: "Subject", value: o.subject },
        { name: "Message-ID", value: `<in-${o.id}@mail.example>` },
        ...(o.inReplyTo ? [{ name: "In-Reply-To", value: `<${o.inReplyTo}>` }] : []),
        ...(o.extra ?? []).map(([name, value]) => ({ name, value })),
      ],
      parts: [{ mimeType: "text/plain", headers: [{ name: "Content-Type", value: "text/plain; charset=UTF-8" }], body: { data: b64u(o.text) } }],
    },
  };
}

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString("utf8");
  const u = new URL(req.url!, "http://x");
  const send = (status: number, json: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(json));
  };
  if (u.pathname === "/token") {
    const f = new URLSearchParams(body);
    if (f.get("grant_type") === "refresh_token") {
      if (flags.invalidGrant) return send(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
      return send(200, { access_token: `at-${++tokens}`, expires_in: 3600 });
    }
    return send(400, { error: "unsupported" });
  }
  if (u.pathname === "/revoke") return send(200, {});
  if (!req.headers.authorization?.startsWith("Bearer at-")) return send(401, { error: { message: "Invalid Credentials", status: "UNAUTHENTICATED" } });
  const p = u.pathname.replace("/gmail/v1/users/me", "");
  if (p === "/profile") return send(200, { emailAddress: "manager@gmail.test" });
  if (p === "/messages/send" && req.method === "POST") {
    const raw = Buffer.from(JSON.parse(body).raw, "base64url").toString("utf8");
    const rfc = hdr(raw, "Message-ID").replace(/[<>]/g, "");
    const inReplyTo = hdr(raw, "In-Reply-To").replace(/[<>]/g, "");
    const prev = sent.find((s) => `rewritten-${s.id}@mail.gmail.com` === inReplyTo);
    const n = sent.length + 1;
    const m: Sent = { id: `s${n}`, threadId: prev ? prev.threadId : `t${n}`, raw, rfc, to: hdr(raw, "To"), subject: hdr(raw, "Subject"), inReplyTo };
    sent.push(m);
    if (flags.failAfterStoreOnce) {
      flags.failAfterStoreOnce = false;
      return send(500, { error: { message: "Backend Error", status: "INTERNAL" } }); // stored, but we never heard back
    }
    return send(200, { id: m.id, threadId: m.threadId });
  }
  if (p === "/messages" && req.method === "GET") {
    const q = u.searchParams.get("q") ?? "";
    const rfc = /rfc822msgid:(\S+)/.exec(q)?.[1];
    if (rfc) return send(200, { messages: sent.filter((s) => s.rfc === rfc).map((s) => ({ id: s.id, threadId: s.threadId })) });
    if (q.includes("in:sent")) {
      const to = /to:(\S+)/.exec(q)?.[1] ?? "";
      const subj = /subject:"([^"]*)"/.exec(q)?.[1] ?? "";
      return send(200, { messages: sent.filter((s) => s.to.includes(to) && s.subject === subj).map((s) => ({ id: s.id, threadId: s.threadId })) });
    }
    const after = Number(/after:(\d+)/.exec(q)?.[1] ?? 0);
    const mine = !q.includes("-from:me");
    return send(200, { messages: inbox.filter((m) => Number(m.internalDate) / 1000 >= after && (mine || !m.payload.headers.find((h: any) => h.name === "From").value.includes("manager@gmail.test"))).map((m) => ({ id: m.id, threadId: m.threadId })) });
  }
  const one = /^\/messages\/([^/]+)$/.exec(p);
  if (one && req.method === "GET") {
    fetchCount[one[1]] = (fetchCount[one[1]] ?? 0) + 1;
    const s = sent.find((x) => x.id === one[1]);
    if (s) return send(200, { id: s.id, threadId: s.threadId, payload: { headers: [{ name: "Message-ID", value: `<rewritten-${s.id}@mail.gmail.com>` }, { name: "Subject", value: s.subject }] } }); // Gmail rewrites Message-IDs
    const m = inbox.find((x) => x.id === one[1]);
    return m ? send(200, m) : send(404, { error: { message: "not found" } });
  }
  send(404, { error: { message: "no route " + p } });
});
await new Promise<void>((r) => server.listen(PORT, "127.0.0.1", r));

/* ------------------------------------------------------------------ the scenario */
await query("DELETE FROM runs");
await query("DELETE FROM messages WHERE provider_id LIKE 'in%' OR provider_id LIKE 'x%'");
await query("DELETE FROM kv WHERE key IN ('google','gmail_after','gmail_seen','settings')");
await ensureSettings(true);

const mgr = "manager@gmail.test";
const wb = await buildWorkbook({
  creators: {
    headers: CREATOR_HEADERS,
    rows: [
      ["C-1", "Riya Kapoor", "riya@example.com", "skincare", 10000, 14000],
      ["C-2", "Rohan Mehta", "rohan@example.com", "men's grooming", 9000, 11000],
      ["C-3", "Tanvi Deshmukh", "tanvi@example.com", "Marathi beauty", 5000, 6500],
    ],
  },
  invitations: {
    headers: INVITE_HEADERS,
    rows: [
      ["INV-001", "C-1", "Glow Serum Launch", "Vitamin C Serum", "1 Reel and 2 Stories", "2026-12-15", mgr],
      ["INV-002", "C-2", "Glow Serum Launch", "Vitamin C Serum", "1 Reel and 2 Stories", "2026-12-15", mgr],
      ["INV-003", "C-3", "Glow Serum Launch", "Vitamin C Serum", "1 Reel and 2 Stories", "2026-12-15", mgr],
    ],
  },
});
const v = await validateWorkbook(wb, "t.xlsx");
if (!v.ok) throw new Error("roster invalid");
const run = await createRun(v.data, "fake-google.xlsx", "fake-google-" + Date.now());
if (!run.ok) throw new Error("run not created");
const opener = async (code: string) => (await query(`SELECT m.provider_id, m.thread_id, m.rfc_message_id FROM messages m JOIN invitations i ON i.id=m.invitation_id WHERE m.kind='OPENER' AND i.invite_code=$1 ORDER BY i.created_at DESC LIMIT 1`, [code])).rows[0];
const inv = async (code: string) => (await query(`SELECT * FROM invitations WHERE invite_code=$1 ORDER BY created_at DESC LIMIT 1`, [code])).rows[0];

// 1. Google is not connected: emails wait (no attempt burned), nothing is lost, the reason is plain
await tick();
let q = (await query(`SELECT send_state, send_attempts, send_error FROM messages WHERE kind='OPENER' ORDER BY created_at`)).rows;
check("not connected: all 3 openers wait in the queue (no attempts used)", q.length === 3 && q.every((m) => m.send_state === "queued" && m.send_attempts === 0 && /isn't connected/i.test(m.send_error)), JSON.stringify(q));
check("nothing reached Google", sent.length === 0);

// 2. Connect Google: the held emails go out
await saveConnection(mgr, "rt-1", ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"]);
check("status shows connected as the account", (await googleStatus()).connected === true && (await googleStatus()).email === mgr);
check("refresh token is not stored in plain text", !(await query(`SELECT value FROM kv WHERE key='google'`)).rows[0].value.includes("rt-1"));
await tick();
check("after connecting, all 3 openers are sent", sent.length === 3, String(sent.length));
const a1 = await inv("INV-001");
const oA = await opener("INV-001");
const m1 = await simpleParser(sent.find((x) => x.id === oA.provider_id)!.raw);
check("opener: From is the connected Gmail with the GlowLeaf name; To is the creator; subject starts [INV-001]", m1.from?.value[0].address === mgr && m1.from?.value[0].name === "GlowLeaf" && (m1.to as any).value[0].address === "riya@example.com" && /^\[INV-001\] /.test(m1.subject ?? ""), JSON.stringify([m1.from?.text, m1.to, m1.subject]));
check("opener: designed HTML (hosted logo, no stray attachment) + plain text + List-Unsubscribe + PDF agreement attached", !!m1.html && !!m1.text && /glowleaf-leaf\.png/.test(String(m1.html)) && m1.attachments.length === 1 && m1.headerLines.some((l) => l.key === "list-unsubscribe") && m1.attachments.some((a) => a.contentType === "application/pdf" && /Agreement-INV-001/.test(a.filename ?? "")), JSON.stringify([m1.replyTo?.text, m1.headers.get("list-unsubscribe"), m1.attachments.length]));
check("opener: the PDF is a real PDF", m1.attachments.find((a) => a.contentType === "application/pdf")!.content.subarray(0, 5).toString() === "%PDF-");
check("opener: private reply address is the account plus a tag", (m1.replyTo as any)?.value[0].address === `manager+inv-001.${a1.token}@gmail.test`, JSON.stringify(m1.replyTo));
check("opener: offers the standard fee, not the maximum", /Rs 10,000/.test(String(m1.text)) && !/14,000/.test(String(m1.text) + String(m1.html)));
check("Gmail ids recorded; the REAL (rewritten) Message-ID was read back", /^s\d$/.test(oA.provider_id) && /^t\d$/.test(oA.thread_id) && oA.rfc_message_id === `rewritten-${oA.provider_id}@mail.gmail.com`, JSON.stringify(oA));
check("invitation moved to AWAITING / OFFER_SENT", (await inv("INV-001")).status === "AWAITING" && (await inv("INV-001")).stage === "OFFER_SENT");

// 3. A reply to the private address (token) -> read from the inbox, matched, decided, answered
const b = await inv("INV-002");
const c = await inv("INV-003");
inbox.push(inboxMsg({ id: "in1", threadId: "x1", from: "Riya Kapoor <riya@example.com>", to: `GlowLeaf <manager+inv-001.${a1.token}@gmail.test>`, subject: "Re: [INV-001] GlowLeaf x Vitamin C Serum: collab invite", text: "Hi! Can you do 12k?\n\nOn Mon, 1 Dec 2026, GlowLeaf wrote:\n> Our fee is Rs 10,000" }));
await tick();
const r1 = (await query(`SELECT matched_by, flags FROM messages WHERE provider_id='in1'`)).rows[0];
check("reply matched by the private token", r1?.matched_by === "token" && !r1.flags.includes("sender_mismatch"), JSON.stringify(r1));
check("asked 12k within the approved range -> agreed, confirmation requested", (await inv("INV-001")).stage === "CONFIRM_ASKED" && (await inv("INV-001")).current_fee === 12000);
const s3 = sent[sent.length - 1];
check("the follow-up went out as Gmail, threaded under the first email (In-Reply-To = the real Message-ID)", /Confirming your fee/.test(s3.subject) && s3.inReplyTo === oA.rfc_message_id, JSON.stringify([s3.subject, s3.inReplyTo]));

// 4. A reply that only carries In-Reply-To (no token): "Ok will do it" is a deal
inbox.push(inboxMsg({ id: "in2", threadId: "x2", from: "rohan@example.com", to: mgr, subject: "Re: your invite", text: "Ok will do it", inReplyTo: (await opener("INV-002")).rfc_message_id }));
await tick();
check("matched by In-Reply-To; plain 'Ok will do it' confirms at the offered fee", (await query(`SELECT matched_by FROM messages WHERE provider_id='in2'`)).rows[0]?.matched_by === "header" && (await inv("INV-002")).status === "CONFIRMED" && (await inv("INV-002")).agreed_fee === 9000, JSON.stringify(await inv("INV-002")));
const accept = sent.find((s) => /you're confirmed|you.re confirmed/i.test(s.subject) && s.to.includes("rohan"));
const acc = accept ? await simpleParser(accept.raw) : null;
check("confirmation email carries the CONFIRMED agreement PDF", !!acc?.attachments.some((a) => /confirmed\.pdf$/i.test(a.filename ?? "")), JSON.stringify(acc?.attachments.map((a) => a.filename)));

// 5. A reply found only by Gmail conversation (thread)
inbox.push(inboxMsg({ id: "in3", threadId: oA.thread_id, from: "riya@example.com", to: mgr, subject: "Re: Confirming", text: "YES, Rs 12,000" }));
await tick();
check("matched by the Gmail conversation; clear yes confirms 12000", (await query(`SELECT matched_by FROM messages WHERE provider_id='in3'`)).rows[0]?.matched_by === "thread" && (await inv("INV-001")).status === "CONFIRMED" && (await inv("INV-001")).agreed_fee === 12000, JSON.stringify(await inv("INV-001")));

// 6. PRIVACY: the manager's real inbox has other mail. It must never be stored.
inbox.push(inboxMsg({ id: "in4", threadId: "x4", from: "Shop <promo@shop.example>", to: mgr, subject: "Big sale this weekend!", text: "50% off everything. Unsubscribe here." }));
inbox.push(inboxMsg({ id: "in5", threadId: "x5", from: "Boss <boss@company.example>", to: mgr, subject: "Lunch on Friday?", text: "Private conversation" }));
inbox.push(inboxMsg({ id: "in6", threadId: "x6", from: "stranger@example.org", to: mgr, subject: "[INV-999] hello", text: "somebody quoting an invite id" }));
inbox.push(inboxMsg({ id: "in7", threadId: "x7", from: `GlowLeaf <${mgr}>`, to: mgr, subject: "ESCALATION [INV-004]", text: "our own mail to ourselves" }));
await tick();
const stored = (await query(`SELECT provider_id, flags FROM messages WHERE direction='in' AND provider_id IN ('in4','in5','in6','in7')`)).rows;
check("newsletters, private mail and our own self-sent mail are NOT stored", !stored.some((m) => ["in4", "in5", "in7"].includes(m.provider_id)), JSON.stringify(stored));
check("an [INV-xxx] subject from a stranger is kept for review, unmatched, never acted on", stored.some((m) => m.provider_id === "in6" && m.flags.includes("unmatched")));
const before = { in4: fetchCount["in4"], in5: fetchCount["in5"] };
await tick();
check("ignored mail is not re-downloaded on the next check", fetchCount["in4"] === before.in4 && fetchCount["in5"] === before.in5, JSON.stringify([before, fetchCount["in4"]]));

// 7. A bounce notice in the conversation of INV-003's email
inbox.push(inboxMsg({ id: "in8", threadId: (await opener("INV-003")).thread_id, from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", to: mgr, subject: "Delivery Status Notification (Failure)", text: "550 5.1.1 The email account that you tried to reach does not exist." }));
await tick();
const c2 = await inv("INV-003");
check("bounce notice -> NO_RESPONSE immediately, with a plain reason", c2.status === "NO_RESPONSE" && c2.bounced === true && /didn't work|bounced/i.test(c2.outcome_reason ?? ""), JSON.stringify(c2));

// 8. The send succeeds at Gmail but the reply is lost (crash): the retry must NOT send a second copy
const mgrSend = await sendForManager(a1.id, "Quick note", "Hi Riya,\n\nA quick note about your confirmed post.\n\nTeam GlowLeaf", false);
check("manager email queued", mgrSend.status === 200, JSON.stringify(mgrSend));
const countBefore = sent.length;
flags.failAfterStoreOnce = true;
await tick();
check("first attempt reached Gmail but failed to confirm (state: failed)", sent.length === countBefore + 1 && (await query(`SELECT send_state FROM messages WHERE kind='MANAGER_1'`)).rows[0].send_state === "failed");
await query(`UPDATE messages SET next_attempt_at = now() WHERE kind='MANAGER_1'`);
await tick();
check("retry found the earlier send in Gmail's Sent folder: NO duplicate email", sent.length === countBefore + 1 && (await query(`SELECT send_state FROM messages WHERE kind='MANAGER_1'`)).rows[0].send_state === "sent", String(sent.length - countBefore));
const mm = await simpleParser(sent[sent.length - 1].raw);
check("manager email: subject starts [INV-001], replies go to the manager's own inbox", /^\[INV-001\]/.test(mm.subject ?? "") && (mm.replyTo as any)?.value[0].address === mgr, JSON.stringify([mm.subject, mm.replyTo?.text]));

// 9. Google revokes access: emails wait, the problem is shown in plain words; reconnecting releases them
flags.invalidGrant = true;
dropAccessToken();
await sendForManager(a1.id, "Second note", "Hi Riya,\n\nOne more thing about the post.\n\nTeam GlowLeaf", false);
const n9 = sent.length;
await tick();
const st = await googleStatus();
check("revoked access: status shows a plain-words problem and not connected", st.connected === false && /expired or was revoked/i.test(st.problem ?? ""), JSON.stringify(st));
check("the email is held, not lost, and no attempt was burned", sent.length === n9 && (await query(`SELECT send_state, send_attempts FROM messages WHERE kind='MANAGER_2'`)).rows[0].send_state === "queued" && (await query(`SELECT send_attempts FROM messages WHERE kind='MANAGER_2'`)).rows[0].send_attempts === 0);
flags.invalidGrant = false;
await saveConnection(mgr, "rt-2", ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"]);
await query(`UPDATE messages SET next_attempt_at = now() WHERE kind='MANAGER_2'`);
await tick();
check("after reconnecting, the held email goes out", sent.length === n9 + 1 && (await googleStatus()).connected === true);

// invariants
const dup = (await query(`SELECT invitation_id, kind, count(*) FROM messages WHERE direction='out' AND invitation_id IS NOT NULL GROUP BY 1,2 HAVING count(*) > 1`)).rows;
check("never two emails of the same kind to one invitation", dup.length === 0, JSON.stringify(dup));
check("every email Gmail received carries the GlowLeaf message header", (await Promise.all(sent.map((s) => simpleParser(s.raw)))).every((p) => !!p.headers.get("x-glowleaf-message")));

server.close();
await query("DELETE FROM runs");
await query("DELETE FROM messages WHERE provider_id LIKE 'in%'");
await query("DELETE FROM kv WHERE key IN ('google','gmail_after','gmail_seen')");
await pool().end();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
