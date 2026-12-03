import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWorkbook, CREATOR_HEADERS, INVITE_HEADERS, type SheetData } from "./build.ts";
import { validateWorkbook } from "./validate.ts";

const creators = (): SheetData => ({
  headers: CREATOR_HEADERS,
  rows: [
    ["C-001", "Aanya Kapoor", "aanya@example.com", "skincare", 12000, 15000],
    ["C-002", "Rohan Mehta", "rohan@example.com", "grooming", 9000, 11000],
    ["C-003", "Priya Nair", "priya@example.com", "GRWM", 15000, 18000],
  ],
});
const invites = (): SheetData => ({
  headers: INVITE_HEADERS,
  rows: [
    ["INV-001", "C-001", "Glow", "Serum", "1 Reel", "2026-12-20", "m@x.com"],
    ["INV-002", "C-002", "Glow", "Serum", "1 Reel", "2026-12-20", "m@x.com"],
  ],
});
const check = async (c: SheetData | null, i: SheetData | null, name = "r.xlsx") =>
  validateWorkbook(await buildWorkbook({ creators: c, invitations: i }), name);
const codes = (r: Awaited<ReturnType<typeof check>>) => (r.ok ? [] : r.errors.map((e) => e.code));

test("clean file parses; uninvited creators are skipped with a warning", async () => {
  const r = await check(creators(), invites());
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.data.invitations.length, 2);
    assert.equal(r.data.creators.length, 2);
    assert.equal(r.data.creators[0].standardFee, 12000);
    assert.equal(r.data.campaign, "Glow");
    assert.equal(r.data.warnings.length, 1);
  }
});

test("missing sheet", async () => {
  assert.deepEqual(codes(await check(creators(), null)), ["E05"]);
  assert.deepEqual(codes(await check(null, invites())), ["E05"]);
});

test("unknown creator is named with its row", async () => {
  const i = invites();
  i.rows[1][1] = "C-099";
  const r = await check(creators(), i);
  assert.ok(!r.ok);
  if (!r.ok) {
    assert.equal(r.errors[0].code, "E15");
    assert.equal(r.errors[0].row, 3);
    assert.match(r.errors[0].message, /C-099/);
  }
});

test("creator with no email / invitation with no manager email", async () => {
  const c = creators();
  c.rows[0][2] = "";
  assert.ok(codes(await check(c, invites())).includes("E08"));
  const i = invites();
  i.rows[0][6] = "";
  assert.ok(codes(await check(creators(), i)).includes("E20"));
});

test("fee rules: standard above max, zero, text; all errors reported together", async () => {
  const c = creators();
  c.rows[0][4] = 20000;
  c.rows[1][4] = 0;
  const i = invites();
  i.rows.push(["INV-003", "C-404", "Glow", "Serum", "1 Reel", "2026-12-20", "m@x.com"]);
  const r = await check(c, i);
  assert.ok(!r.ok);
  if (!r.ok) {
    const cs = r.errors.map((e) => e.code);
    assert.ok(cs.includes("E11") && cs.includes("E10") && cs.includes("E15"));
  }
});

test("formatted fees and tolerant names", async () => {
  const c = creators();
  c.rows[0][4] = "₹12,000";
  c.rows[0][5] = "15k";
  const r = await validateWorkbook(await buildWorkbook({ creators: c, invitations: invites(), creatorsName: "creator list", invitationsName: " INVITES " }), "r.xlsx");
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([r.data.creators[0].standardFee, r.data.creators[0].maxFee], [12000, 15000]);
});

test("duplicates", async () => {
  const i = invites();
  i.rows[1][0] = "INV-001";
  assert.ok(codes(await check(creators(), i)).includes("E14"));
  const i2 = invites();
  i2.rows[1][1] = "C-001";
  assert.ok(codes(await check(creators(), i2)).includes("E16"));
});

test("wrong file type", async () => {
  const r = await validateWorkbook(Buffer.from("a,b\n1,2"), "roster.csv");
  assert.deepEqual(codes(r), ["E01"]);
  const g = await validateWorkbook(Buffer.from("not a zip file at all"), "roster.xlsx");
  assert.deepEqual(codes(g), ["E03"]);
});

// ---- the official input format (snake_case headers, no product column, real Excel dates)
const OFFICIAL_C: SheetData = {
  headers: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"],
  rows: [["C001", "Riya Kapoor", "riya.kapoor@example.com", "Skincare", 10000, 14000]],
};
const OFFICIAL_I: SheetData = {
  headers: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
  rows: [["INV-001", "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"]],
};

test("official template format parses (no product column: campaign names the product)", async () => {
  const r = await check(OFFICIAL_C, OFFICIAL_I);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.data.invitations[0].product, "Glow Serum Launch");
    assert.equal(r.data.invitations[0].deliverable, "1 Reel and 2 Stories");
    assert.equal(r.data.creators[0].maxFee, 14000);
  }
});

test("official format edge cases: ids with spacing/case, text fees, Excel dates, blank rows, extra columns", async () => {
  const c: SheetData = {
    headers: [...OFFICIAL_C.headers, "notes"],
    rows: [["  c001 ", "Riya Kapoor", " Riya.Kapoor@Example.com ", "Skincare", "10,000", "₹14,000", "vip"], [null, null, null, null, null, null, null]],
  };
  const i: SheetData = {
    headers: OFFICIAL_I.headers,
    rows: [["inv-001", "C001", "Glow Serum Launch", "1 Reel", new Date(Date.UTC(2026, 11, 15)) as unknown as string, "Manager@Example.com"]],
  };
  const r = await check(c, i);
  assert.ok(r.ok, JSON.stringify(r));
  if (r.ok) {
    assert.equal(r.data.creators[0].email, "riya.kapoor@example.com");
    assert.equal(r.data.creators[0].standardFee, 10000);
    assert.equal(r.data.invitations[0].inviteCode, "INV-001");
    assert.equal(r.data.invitations[0].postDeadline, "2026-12-15");
    assert.equal(r.data.invitations[0].managerEmail, "manager@example.com");
  }
});

test("official format exceptions: every case yields a clear error, never a crash", async () => {
  const bad = (mutC: (r: any[][]) => void, mutI: (r: any[][]) => void) => {
    const c = structuredClone(OFFICIAL_C);
    const i = structuredClone(OFFICIAL_I);
    mutC(c.rows);
    mutI(i.rows);
    return check(c, i);
  };
  assert.ok(codes(await bad((r) => (r[0][2] = null), () => {})).includes("E08")); // creator without email
  assert.ok(codes(await bad(() => {}, (r) => (r[0][5] = null))).includes("E20")); // invitation without manager
  assert.ok(codes(await bad(() => {}, (r) => (r[0][1] = "C999"))).includes("E15")); // unknown creator
  assert.ok(codes(await bad((r) => (r[0][2] = "not-an-email"), () => {})).includes("E12"));
  assert.ok(codes(await bad((r) => (r[0][5] = 5000), () => {})).includes("E11")); // max below standard
  assert.ok(codes(await bad((r) => (r[0][4] = -1), () => {})).includes("E10"));
  assert.ok(codes(await bad((r) => (r[0][4] = "ten thousand"), () => {})).includes("E09"));
  assert.ok(codes(await bad(() => {}, (r) => (r[0][4] = null))).includes("E08")); // no deadline
  assert.deepEqual(codes(await check({ headers: OFFICIAL_C.headers, rows: [] }, OFFICIAL_I)).includes("E07"), true); // empty creators
  assert.ok(codes(await check(OFFICIAL_C, { headers: OFFICIAL_I.headers, rows: [] })).includes("E07")); // header-only invitations
  assert.ok(codes(await check({ headers: ["a", "b"], rows: [["x", "y"]] }, OFFICIAL_I)).includes("E06")); // wrong headers
});

test("sheets are recognised by their headings when the names don't match (Apple Numbers: 'Sheet 1', 'Sheet 1_1')", async () => {
  const r = await validateWorkbook(await buildWorkbook({ creators: OFFICIAL_C, invitations: OFFICIAL_I, creatorsName: "Sheet 1", invitationsName: "Sheet 1_1" }), "n.xlsx");
  assert.ok(r.ok, JSON.stringify(r));
  const r2 = await validateWorkbook(await buildWorkbook({ creators: OFFICIAL_C, invitations: OFFICIAL_I, creatorsName: "Sheet 1-Table 1", invitationsName: "Sheet 2-Table 1" }), "n.xlsx");
  assert.ok(r2.ok, JSON.stringify(r2));
  // reversed order still maps correctly
  const r3 = await validateWorkbook(await buildWorkbook({ creators: OFFICIAL_I, invitations: OFFICIAL_C, creatorsName: "Table A", invitationsName: "Table B" }), "n.xlsx");
  assert.ok(r3.ok, JSON.stringify(r3));
  // a genuinely wrong file is still rejected with a clear error
  const bad = await validateWorkbook(await buildWorkbook({ creators: { headers: ["a", "b", "c"], rows: [[1, 2, 3]] }, invitations: { headers: ["x", "y"], rows: [[1, 2]] }, creatorsName: "Sheet 1", invitationsName: "Sheet 2" }), "n.xlsx");
  assert.ok(!bad.ok && bad.errors.some((e) => e.code === "E05"));
});

test("invite IDs that cannot be used in an email subject are rejected up front (E25), not as a crash", async () => {
  const { buildWorkbook, CREATOR_HEADERS, INVITE_HEADERS } = await import("./build.ts");
  const mk = (id: string) => buildWorkbook({ creators: { headers: CREATOR_HEADERS, rows: [["C-1", "A", "a@example.com", "x", 12000, 15000]] }, invitations: { headers: INVITE_HEADERS, rows: [[id, "C-1", "QA", "S", "1 Reel", "2026-12-31", "m@example.com"]] } });
  for (const bad of ["INV 001", "ABC-001", "001", "INV-001/A", "INV-É1", "INV-1.2", "INV-001'; --", "INV-" + "9".repeat(60)]) {
    const r: any = await validateWorkbook(await mk(bad), "t.xlsx");
    assert.equal(r.ok, false, bad);
    assert.ok(r.errors.some((e: any) => e.code === "E25"), bad);
  }
  for (const ok of ["INV-001", "inv-001", "INV-A_b-9"]) assert.equal(((await validateWorkbook(await mk(ok), "t.xlsx")) as any).ok, true, ok);
});
