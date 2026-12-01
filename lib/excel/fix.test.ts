import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWorkbook, CREATOR_HEADERS, INVITE_HEADERS, type SheetData } from "./build.ts";
import { draftToWorkbook, extractDraft, type Draft } from "./draft.ts";
import { explain, explainAll } from "./explain.ts";
import { validateWorkbook } from "./validate.ts";
import { plainOutcome, plainSendError, plainSilence } from "../domain/plain.ts";
import { decideReply } from "../domain/decide.ts";

const C: SheetData = { headers: CREATOR_HEADERS, rows: [["C-1", "Aanya", "aanya@example.com", "skin", 12000, 15000], ["C-2", "Rohan", "", "men", "twelve", 9000]] };
const I: SheetData = {
  headers: INVITE_HEADERS,
  rows: [
    ["INV-1", "C-1", "Glow", "Serum", "1 Reel", "2026-12-20", "m@x.com"],
    ["INV-2", "C-2", "Glow", "Serum", "1 Reel", "2026-12-20", ""],
    ["INV-3", "C-9", "Glow", "Serum", "1 Reel", "2026-12-20", "m@x.com"],
  ],
};

test("every error comes back with where / why / fix in plain words", async () => {
  const r = await validateWorkbook(await buildWorkbook({ creators: C, invitations: I }), "x.xlsx");
  assert.ok(!r.ok);
  if (!r.ok) {
    const ex = explainAll(r.errors);
    assert.ok(ex.length >= 4);
    for (const e of ex) {
      assert.ok(e.where.length > 3 && e.why.length > 25 && e.fix.length > 10, e.code);
      assert.ok(!/undefined|\[object/.test(e.why + e.fix + e.where), e.code);
    }
    assert.ok(ex.some((e) => e.code === "E08" && /email address/i.test(e.why)));
    assert.ok(ex.some((e) => e.code === "E15" && e.table === "invitations" && /Invitations list, row 4/.test(e.where)));
  }
  for (const code of ["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E09", "E10", "E11", "E12", "E13", "E14", "E16", "E17", "E18", "E20", "E22", "E23", "E24", "E99"]) {
    const e = explain({ code, sheet: null, row: null, field: null, message: "m" });
    assert.ok(e.why.length > 25 && e.fix.length > 10, code);
  }
});

test("fix on the website: edit the cells, rebuild, and it validates (rows keep their numbers)", async () => {
  const buf = await buildWorkbook({ creators: C, invitations: I });
  const draft = (await extractDraft(buf)) as Draft;
  assert.equal(draft.creators.rows.length, 2);
  assert.equal(draft.invitations.rows[2].row, 4);
  draft.creators.rows[1].cells[2] = "rohan@example.com"; // email
  draft.creators.rows[1].cells[4] = "9,000"; // standard fee
  draft.creators.rows[1].cells[5] = "11000";
  draft.invitations.rows[1].cells[6] = "m@x.com"; // manager
  draft.invitations.rows.splice(2, 1); // delete the bad invitation
  const fixed = await draftToWorkbook(draft);
  const v = await validateWorkbook(fixed, "fixed.xlsx");
  assert.ok(v.ok, JSON.stringify(v));
  if (v.ok) assert.equal(v.data.invitations.length, 2);
});

test("a missing list can be created on the website from an empty draft", async () => {
  const d = await extractDraft(await buildWorkbook({ creators: C, invitations: null }));
  assert.ok(d && d.creators.found && !d.invitations.found && d.invitations.rows.length === 0);
  const wb = await draftToWorkbook({
    creators: { rows: [{ row: null, cells: ["C-1", "Aanya", "aanya@example.com", "skin", "12000", "15000"] }] },
    invitations: { rows: [{ row: null, cells: ["INV-1", "C-1", "Glow", "", "1 Reel", "2026-12-20", "m@x.com"] }] },
  });
  const v = await validateWorkbook(wb, "n.xlsx");
  assert.ok(v.ok, JSON.stringify(v));
});

test("official sample round-trips through the editor", async () => {
  const buf = readFileSync(new URL("../../samples/official-sample.xlsx", import.meta.url));
  const d = (await extractDraft(buf)) as Draft;
  assert.equal(d.creators.rows[0].cells[0], "C001");
  const v = await validateWorkbook(await draftToWorkbook(d), "x.xlsx");
  assert.ok(v.ok, JSON.stringify(v));
});

test("run outcomes and send failures are explained in plain words", () => {
  const f = { status: "AWAITING" as const, stage: "OFFER_SENT" as const, standard: 12000, max: 15000, currentFee: 12000, counterSent: false, clarificationCount: 0, optedOut: false, sent: [] };
  const reading = { intent: "ASK" as const, yes: false, amounts: [20000], askAmount: 20000, range: false, tax: false, perUnit: false, foreignCurrency: false, barter: false, optOut: false, extraTerm: null, autoReply: false, lowConfidence: false, quote: "" };
  const counter = decideReply(f, reading);
  const t = plainOutcome(counter, f)!;
  assert.match(t, /₹20,000/);
  assert.match(t, /₹15,000/);
  assert.match(plainSilence("OFFER_SENT", { reminderSent: true, currentFee: 12000, max: 15000 }, false), /even after one reminder/);
  assert.match(plainSendError("Google isn't connected. Connect it in Settings to send and receive email.")!, /Connect Google in Settings/i);
  assert.match(plainSendError("Google sign-in expired or was revoked. Please connect Google again in Settings.")!, /Reconnect Google/i);
  assert.match(plainSendError("403 insufficientPermissions Request had insufficient authentication scopes")!, /permission/i);
  assert.match(plainSendError("429 rateLimitExceeded User-rate limit exceeded")!, /try again/i);
  assert.match(plainSendError("500 Backend Error")!, /try again/i);
  assert.equal(plainSendError(null), null);
});
