import { test } from "node:test";
import assert from "node:assert/strict";
import { amountsAboveCap, defaultSubject, draftEmail, eligibility, normaliseSubject, renderManagerEmail, templateDraft, type WriteCtx } from "./manager-email.ts";

const ctx = (o: Partial<WriteCtx> = {}): WriteCtx => ({
  inviteCode: "INV-004",
  status: "ESCALATED",
  optedOut: false,
  suppressed: false,
  bounced: false,
  creatorName: "Sana Qureshi",
  creatorEmail: "sana@example.com",
  product: "Glow Serum Launch",
  deliverable: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  managerEmail: "manager@example.com",
  currentFee: 8000,
  agreedFee: null,
  standardFee: 8000,
  maxFee: 10000,
  escalationReason: "Exclusivity requested",
  escalationQuote: "I'd need exclusivity for 3 months",
  ...o,
});

test("who the manager may write to: never mid-conversation, never opted-out, never bounced", () => {
  assert.equal(eligibility(ctx()).canWrite, true);
  for (const s of ["ESCALATED", "DECLINED", "NO_RESPONSE", "CONFIRMED"]) assert.equal(eligibility(ctx({ status: s })).canWrite, true, s);
  for (const s of ["QUEUED", "AWAITING"]) assert.equal(eligibility(ctx({ status: s })).canWrite, false, s);
  assert.match(eligibility(ctx({ optedOut: true })).reason!, /asked not to be emailed/);
  assert.match(eligibility(ctx({ suppressed: true })).reason!, /asked not to be emailed/);
  assert.match(eligibility(ctx({ bounced: true })).reason!, /didn't work/);
});

test("subject always starts with the invite ID, whatever the manager types", () => {
  const c = ctx();
  assert.equal(defaultSubject(c), "[INV-004] Re: GlowLeaf x Glow Serum Launch");
  assert.equal(normaliseSubject("About your request", c), "[INV-004] About your request");
  assert.equal(normaliseSubject("[INV-999] [INV-004] Hello", c), "[INV-004] Hello");
  assert.equal(normaliseSubject("", c), "[INV-004] Re: GlowLeaf x Glow Serum Launch");
  assert.equal(normaliseSubject("Line1\r\nLine2", c), "[INV-004] Line1 Line2");
  assert.ok(normaliseSubject("x".repeat(500), c).length <= 160);
});

test("starter drafts exist for every stance, address the creator, and invent no money", () => {
  for (const stance of ["agree", "decline", "ask", "custom"] as const) {
    const d = templateDraft(ctx(), stance, "We can do 3 months if the fee becomes Rs 12,000");
    assert.match(d.body, /^Hi Sana,/);
    assert.match(d.body, /Team GlowLeaf$/);
    assert.ok(d.body.split(/\s+/).length < 130, stance);
    assert.ok(!/maximum|ceiling|approved/i.test(d.body), stance);
  }
  assert.match(templateDraft(ctx(), "agree", "").body, /exclusivity/);
  assert.match(templateDraft(ctx(), "decline", "").body, /Rs 8,000 still stands/);
  assert.match(templateDraft(ctx({ status: "CONFIRMED", agreedFee: 8000 }), "decline", "").body, /confirmed collaboration stays exactly as agreed/);
});

test("without an AI key the 'AI' button still gives a usable starter draft", async () => {
  const d = await draftEmail(ctx(), "ask", "");
  assert.equal(d.by, "template");
  assert.match(d.body, /could you tell us a bit more/);
});

test("amounts above the creator's approved maximum are flagged for confirmation", () => {
  assert.deepEqual(amountsAboveCap("We can do Rs 12,000 for that.", 10000), [12000]);
  assert.deepEqual(amountsAboveCap("The fee stays at Rs 10,000.", 10000), []);
  assert.deepEqual(amountsAboveCap("We'll post 2 stories by the 15th, 3 months.", 10000), []);
  assert.deepEqual(amountsAboveCap("How about 25k?", 10000), [25000]);
});

test("the manager's email is dressed in the GlowLeaf look and HTML-escaped", () => {
  const e = renderManagerEmail(ctx(), "[INV-004] Hello", "Hi Sana,\n\nThanks <script>alert(1)</script> & welcome.\nSecond line.\n\nTeam GlowLeaf");
  assert.ok(e.html!.startsWith("<!doctype html>"));
  assert.ok(!e.html!.includes("<script>"));
  assert.match(e.html!, /&lt;script&gt;/);
  assert.match(e.html!, /Second line/);
  assert.ok(e.text.startsWith("Hi Sana,"));
  assert.equal(e.subject, "[INV-004] Hello");
});
