import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateText, holdReason, holds, mergeAi, noticeLines, type Level } from "./evaluate.ts";

const lvl = (t: string): Level => evaluateText(t).level;
const codes = (t: string) => evaluateText(t).signals.map((s) => s.code);

test("normal, clear replies raise NO flag (no false alarms on ordinary acceptance, asks or declines)", () => {
  for (const t of [
    "Ok will do it",
    "Yes, 12000 works for me!",
    "Sure, happy to do it",
    "I agree to the terms",
    "I accept the agreement, count me in",
    "Sounds great, count me in!",
    "Yes please go ahead",
    "Absolutely, I'll do it",
    "haan ji theek hai, done",
    "Can you do 14k?",
    "Thanks! Looking forward to it.",
    "Not interested, thanks.",
    "Done at 15k",
    "Hi Riya here, yes I'm in. Thanks in advance!",
    "Great, I will post the reel on the 15th.",
    "Love the product, excited to work with you",
    "Okay, I'll do it for Rs 14,000",
    "Please send the brief",
  ]) {
    assert.equal(lvl(t), "none", `${t} -> ${codes(t)}`);
  }
});

test("slight hesitation or doubt is spotted", () => {
  for (const t of [
    "Ok I guess",
    "I'll probably be able to do it",
    "Maybe, let me check my schedule",
    "I'm not sure yet",
    "Will try my best",
    "Yes but I'm quite busy that week",
    "Sure, if possible",
    "Let me think about it",
    "I'll discuss with my agency and get back to you",
    "Okay?",
    "Sounds good, hopefully it works out",
    "Yes, although I'm a bit worried about the timeline",
    "shayad ho jaayega, soch ke batati hoon",
    "Yeah right, great offer",
    "I'm travelling that week, ok I think so",
  ]) {
    const e = evaluateText(t);
    assert.ok(["doubt", "concern", "alarm"].includes(e.level), `${t} -> ${e.level}`);
  }
  assert.equal(lvl("Ok I guess"), "doubt");
});

test("worries and complaints are 'concern'", () => {
  for (const [t, code] of [
    ["I'm disappointed with the offer", "anger"],
    ["Will you pay half in advance?", "payment"],
    ["I haven't been paid by a previous brand, how soon will you pay?", "payment"],
    ["Can you call me? I have questions", "contact"],
    ["I have sensitive skin, is it safe to use?", "product"],
    ["What are the ingredients? Is it vegan?", "product"],
    ["The cancellation clause is unfair", "contract"],
    ["The deadline is too tight for me", "deadline"],
    ["Please send me the product first", "first"],
    ["I don't like the product much", "dislike"],
    ["The terms are unclear to me", "contract"],
  ] as const) {
    const e = evaluateText(t);
    assert.ok(e.signals.some((s) => s.code === code), `${t} -> ${codes(t)}`);
    assert.ok(["concern", "alarm"].includes(e.level), `${t} -> ${e.level}`);
  }
});

test("threats, legal language and strong anger are 'alarm'", () => {
  for (const t of ["This is a scam, I will report you", "I will take legal action", "I'll talk to my lawyer", "This is horrible and unprofessional", "Stop spamming me", "I will go public with this"]) {
    assert.equal(lvl(t), "alarm", t);
  }
});

test("pressure about audience or other offers is only information: never stops the automation", () => {
  for (const t of ["I have 200k followers and another brand offered me 25k", "My rate is usually 20k, my audience is very engaged"]) {
    const e = evaluateText(t);
    assert.equal(e.level, "info", t);
    for (const s of ["off", "balanced", "strict"] as const) assert.equal(holds(e, s), false);
  }
});

test("what stops the automation at each sensitivity", () => {
  const doubt = evaluateText("Ok I guess");
  const concern = evaluateText("Will you pay in advance?");
  const alarm = evaluateText("I will sue you");
  const none = evaluateText("Ok will do it");
  assert.deepEqual([doubt, concern, alarm, none].map((e) => holds(e, "off")), [false, false, true, false]);
  assert.deepEqual([doubt, concern, alarm, none].map((e) => holds(e, "balanced")), [false, true, true, false]);
  assert.deepEqual([doubt, concern, alarm, none].map((e) => holds(e, "strict")), [true, true, true, false]);
});

test("the strongest signal sets the level; quotes are the creator's own words; reasons are plain", () => {
  const e = evaluateText("Ok I guess, but I'm worried you won't pay me on time. I will sue if not.");
  assert.equal(e.level, "alarm");
  assert.equal(e.signals[0].code, "legal");
  assert.ok(e.signals.every((s) => s.quote.length > 0 && s.quote.length <= 60));
  assert.match(holdReason(e), /^Serious concern noticed in the reply: Legal or threat language/);
  assert.ok(noticeLines(evaluateText("Ok I guess")).some((l) => /Hesitation: “I guess”/.test(l)));
  assert.equal(noticeLines(evaluateText("followers")).length, 0); // info is never in the manager's list
});

test("the AI reader can add a hint but never remove one", () => {
  const clean = evaluateText("Sure, I can do that");
  assert.equal(clean.level, "none");
  const slight = mergeAi(clean, "slight", ["sounds reluctant"]);
  assert.equal(slight.level, "doubt");
  assert.equal(slight.signals[0].quote, "sounds reluctant");
  assert.equal(mergeAi(clean, "clear", ["complaint about pay"]).level, "concern");
  assert.equal(mergeAi(clean, "none").level, "none");
  assert.equal(mergeAi(clean, undefined).level, "none");
  const rules = evaluateText("I will sue you");
  assert.equal(mergeAi(rules, "none").level, "alarm"); // "none" from the AI cannot lower it
  assert.equal(mergeAi(clean, "slight", ["<script>x</script>"]).signals[0].quote.includes("<"), false);
  assert.equal(mergeAi(clean, "slight", [12345 as unknown]).signals[0].quote, "");
});
