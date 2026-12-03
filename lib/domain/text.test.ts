import { test } from "node:test";
import assert from "node:assert/strict";
import { bareEmail, extraTermSignal, hasOptOut, looksLikeAutoReply, looksLikeBounceSender, stripQuoted } from "./text.ts";

test("quoted history is stripped so old offers are never read as the creator's words", () => {
  assert.equal(stripQuoted("yes\n\nOn Mon, 1 Jan 2026 at 10:00 AM X <x@y.com> wrote:\n> hi").clean, "yes");
  assert.equal(stripQuoted("yes\n-----Original Message-----\nFrom: a").clean, "yes");
  assert.equal(stripQuoted("> quoted only").clean, "");
  assert.equal(stripQuoted("").clean, "");
  assert.equal(stripQuoted("yes\r\n\r\nSent from my iPhone").clean, "yes");
  assert.equal(stripQuoted("ok\n\nFrom: Glow <a@b.c>\nSent: Monday").clean, "ok");
  assert.doesNotThrow(() => stripQuoted("x".repeat(200000)));
});

test("opt-out: every way of saying stop, and a bare STOP (our own footer promises it works)", () => {
  for (const t of ["stop", "Stop", "STOP", "stop.", "Stop please", "unsubscribe", "Please unsubscribe me", "STOP EMAILING", "do not contact me again", "remove me from your list", "take me off", "no more emails", "mujhe mail mat bhejo", "opt out", "please stop"]) assert.equal(hasOptOut(t), true, t);
});

test("opt-out: words that look similar but are not an opt-out", () => {
  for (const t of ["don't stop", "stop the presses", "not interested", "I will not stop posting", "Yes please go ahead", "", "bus stop reel idea"]) assert.equal(hasOptOut(t), false, t);
});

test("extra terms: exclusivity, usage rights, conditions and changes are caught", () => {
  for (const [t, k] of [
    ["I need exclusivity", "exclusivity"], ["exclusive rights for 3 months", "exclusivity"], ["non-compete for 6 months", "exclusivity"],
    ["you can use my content in ads", "usage_rights"], ["usage rights for paid ads", "usage_rights"], ["whitelisting the post", "usage_rights"], ["spark ads ok?", "usage_rights"],
    ["only if you pay 20k", "conditional"], ["advance payment of half", "conditional"], ["50% advance", "conditional"],
    ["can we change the deliverable", "change_request"], ["3 reels instead of 1", "change_request"], ["extra reel for same fee", "change_request"], ["only one story please", "change_request"],
  ] as const) assert.equal(extraTermSignal(t), k, t);
  for (const t of ["sure", "Yes, 12000 works", "I'll post on the 15th", "Looking forward to it"]) assert.equal(extraTermSignal(t), null, t);
});

test("auto-replies and bounces are recognised", () => {
  assert.equal(looksLikeAutoReply({ "auto-submitted": "auto-replied" }, "Re: x", "hi"), true);
  assert.equal(looksLikeAutoReply({ "Auto-Submitted": "no" }, "Re: x", "yes"), false);
  assert.equal(looksLikeAutoReply({}, "Out of office: x", "I am away"), true);
  assert.equal(looksLikeAutoReply({}, "Re: Re: Automatic reply: x", "x"), true);
  assert.equal(looksLikeAutoReply({}, "Re: x", "I am currently out of office until Monday"), true);
  assert.equal(looksLikeAutoReply({ precedence: "bulk" }, "x", "y"), true);
  assert.equal(looksLikeAutoReply({}, "Re: x", "yes"), false);
  assert.equal(looksLikeAutoReply(undefined, "Re: x", "yes"), false);
  assert.equal(looksLikeBounceSender("MAILER-DAEMON@x.com"), true);
  assert.equal(looksLikeBounceSender("postmaster@x.com"), true);
  assert.equal(looksLikeBounceSender("a@b.com"), false);
});

test("addresses are reduced to a clean lower-case email", () => {
  assert.equal(bareEmail("Riya <RIYA@Example.com>"), "riya@example.com");
  assert.equal(bareEmail("  a@b.com "), "a@b.com");
  assert.equal(bareEmail("<x@y.z>"), "x@y.z");
  assert.equal(bareEmail("Riya Sharma <riya+tag@gmail.com>"), "riya+tag@gmail.com");
});
