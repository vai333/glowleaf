import { test } from "node:test";
import assert from "node:assert/strict";
import { renderCreatorEmail, renderEscalation, renderSummary, PDF_FOR, type CreatorKind, type TplCtx } from "./templates.ts";
import { paymentClauses, paymentShort } from "./terms.ts";
import { fallbackCopy, validLine } from "../llm/copywriter.ts";
import { buildContractPdf } from "../pdf/contract.ts";
import { LEAF_PNG_BASE64 } from "./logo-png.ts";

const ctx = (o: Partial<TplCtx> = {}): TplCtx => ({
  inviteCode: "INV-001",
  creatorName: "Riya Kapoor",
  creatorEmail: "riya@example.com",
  product: "Glow Serum Launch",
  deliverable: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  niche: "skincare",
  managerEmail: "manager@example.com",
  fee: 10000,
  replyTo: "inv-001.abc123defg@reply.example.com",
  terms: { paymentDays: 15, advancePercent: 0, liveDays: 30 },
  copy: fallbackCopy({ creatorName: "Riya Kapoor", niche: "skincare", product: "Glow Serum Launch", inviteCode: "INV-001" }),
  ...o,
});

const KINDS: CreatorKind[] = ["OPENER", "REMINDER", "CLARIFY", "CONFIRM_ASK", "COUNTER", "DECLINE", "ACCEPT", "HOLD"];

test("every creator email: subject starts with [INV-xxx], has a designed HTML and a SHORT structured text", () => {
  for (const k of KINDS) {
    const e = renderCreatorEmail(k, ctx());
    assert.match(e.subject, /^\[INV-001\] /, k);
    assert.ok(e.html && e.html.startsWith("<!doctype html>"), k);
    assert.ok(e.html!.includes("/glowleaf-leaf.png") && !e.html!.includes("cid:") && e.html!.includes("<!--TESTNOTE-->"), k);
    assert.ok(e.text.split(/\s+/).length < 120, `${k} text too long: ${e.text.split(/\s+/).length} words`);
    assert.ok(!/undefined|\[object|NaN/.test(e.text + e.html), k);
  }
});

test("fee, dates and payment come from data and appear in offers", () => {
  const e = renderCreatorEmail("OPENER", ctx());
  assert.match(e.text, /Rs 10,000/);
  assert.match(e.text, /15 Dec 2026/);
  assert.match(e.text, /Within 15 days of your post going live/);
  assert.match(e.html!, /₹10,000/);
  assert.match(e.html!, /mailto:inv-001\.abc123defg@reply\.example\.com\?subject=Re%3A%20%5BINV-001%5D/);
  assert.match(decodeURIComponent(e.html!.match(/mailto:[^"]*body=([^"]*)"/)![1]), /^YES, Rs 10,000$/);
  const adv = renderCreatorEmail("OPENER", ctx({ terms: { paymentDays: 20, advancePercent: 30, liveDays: 30 } }));
  assert.match(adv.text, /30% on confirmation, the rest within 20 days/);
});

test("the opener never reveals a cap, and never promises exclusivity or usage", () => {
  const all = KINDS.map((k) => renderCreatorEmail(k, ctx())).map((e) => e.text + (e.html ?? "")).join("\n");
  assert.ok(!/\bmax(imum)?\b approved|ceiling|up to Rs|exclusiv|whitelist|usage rights/i.test(all));
});

test("no reply address configured: still works, with a plain 'reply YES' instead of buttons", () => {
  const e = renderCreatorEmail("OPENER", ctx({ replyTo: null }));
  assert.ok(!e.html!.includes("mailto:"));
  assert.match(e.html!, /reply to this email with YES/i);
});

test("dynamic text is HTML-escaped", () => {
  const e = renderCreatorEmail("OPENER", ctx({ creatorName: '<script>alert(1)</script> Riya', product: 'A&B "Serum"', deliverable: "<b>1 Reel</b>" }));
  assert.ok(!e.html!.includes("<script>") && !e.html!.includes("<b>1 Reel</b>"));
  assert.match(e.html!, /A&amp;B &quot;Serum&quot;/);
});

test("which emails carry which PDF", () => {
  assert.deepEqual([PDF_FOR.OPENER, PDF_FOR.CONFIRM_ASK, PDF_FOR.COUNTER, PDF_FOR.ACCEPT], ["OFFER", "OFFER", "OFFER", "CONFIRMED"]);
  assert.equal(PDF_FOR.REMINDER, undefined);
  assert.equal(PDF_FOR.DECLINE, undefined);
});

test("manager emails: exact subjects; summary is lines only", () => {
  const e = renderEscalation(ctx({ reason: "Exclusivity requested", quote: "I need 3 months exclusivity" }));
  assert.equal(e.subject, "ESCALATION [INV-001]");
  assert.ok(e.html && !/maximum|approved max|ceiling/i.test(e.html + e.text));
  const s = renderSummary(["INV-001 | CONFIRMED | 10000", "INV-002 | DECLINED | -"]);
  assert.equal(s.subject, "Creator outreach summary");
  assert.equal(s.html, undefined);
  assert.equal(s.text, "INV-001 | CONFIRMED | 10000\nINV-002 | DECLINED | -");
});

test("payment terms wording (email card and PDF stay in step)", () => {
  assert.equal(paymentShort(10000, { paymentDays: 15, advancePercent: 0, liveDays: 30 }), "Within 15 days of your post going live");
  const c = paymentClauses(10000, { paymentDays: 15, advancePercent: 30, liveDays: 30 }, "m@x.com");
  assert.match(c[0], /Rs 3,000 \(30%\)/);
  assert.match(c[0], /balance of Rs 7,000/);
  assert.match(c.join(" "), /m@x\.com/);
});

test("the email-writer agent's lines are safe: fallback copy is varied, AI lines must pass strict rules", () => {
  const seen = new Set(["a", "b", "c", "d", "e", "f"].map((s) => fallbackCopy({ creatorName: "R", niche: "skincare", product: "P", inviteCode: "INV-00" + s }).intro));
  assert.ok(seen.size >= 2);
  assert.equal(fallbackCopy({ creatorName: "R", niche: "x1 <bad>", product: "P", inviteCode: "INV-9" }).by, "template");
  assert.ok(!/<bad>/.test(fallbackCopy({ creatorName: "R", niche: "x1 <bad>", product: "P", inviteCode: "INV-9" }).intro));
  assert.equal(validLine("We love how real your skincare content feels, and think this would suit your audience."), true);
  for (const nm of ["skincare", "men's grooming", ""]) {
    const f = fallbackCopy({ creatorName: "R", niche: nm, product: "Glow Serum", inviteCode: "INV-1" });
    assert.equal(validLine(f.intro, 260), true, f.intro);
    assert.equal(validLine(f.nudge, 160), true, f.nudge);
    assert.equal(validLine(f.thanks, 160), true, f.thanks);
  }
  for (const bad of ["We will pay you Rs 5000 for this.", "Exclusivity would be great for both of us here.", "Visit https://glowleaf.example today to see more!", "Guaranteed amazing results for your audience!", "Short.", "Great content 😍 we really love your page so much!", "Your budget friendly audience would love this serum.", "It is a final deal for your lovely page today."]) {
    assert.equal(validLine(bad), false, bad);
  }
});

test("PDF agreement builds, is valid, and is byte-identical on regeneration (safe for retries)", async () => {
  const d = { kind: "OFFER" as const, inviteCode: "INV-001", creatorName: "Riya Kapoor", creatorEmail: "riya@example.com", campaign: "Glow", product: "Glow Serum Launch", deliverable: "1 Reel and 2 Stories", postDeadline: "2026-12-15", fee: 10000, managerEmail: "m@x.com", terms: { paymentDays: 15, advancePercent: 0, liveDays: 30 }, date: new Date("2026-12-01T05:00:00Z") };
  const a = await buildContractPdf(d);
  const b = await buildContractPdf(d);
  assert.equal(a.subarray(0, 5).toString(), "%PDF-");
  assert.ok(a.length > 3000 && a.length < 60000);
  assert.ok(a.equals(b), "PDF bytes must be identical on regeneration");
  const c = await buildContractPdf({ ...d, kind: "CONFIRMED", creatorName: "अनन्या Gupta ₹" });
  assert.equal(c.subarray(0, 5).toString(), "%PDF-"); // non-Latin names never crash it
});

test("embedded logo is a real PNG", () => {
  const png = Buffer.from(LEAF_PNG_BASE64, "base64");
  assert.equal(png.subarray(1, 4).toString(), "PNG");
});
