// The founder summary: one Excel workbook a manager can download from the Run section and forward.
// Sheet 1 is the one-page story (numbers + plain takeaways). The other sheets hold the detail:
// every creator, every exception with its reason, and the payments to plan. Totals are real Excel
// formulas, so the founder can filter or edit and the numbers stay consistent.

import ExcelJS from "exceljs";
import { cfg } from "../config.ts";
import { query } from "../db.ts";
import { ensureSettings } from "../settings.ts";

const INK = "FF0A1105";
const PAPER = "FFF7F7F0";
const MINT = "FF66C974";
const MINT_TINT = "FFE3F5E6";
const AMBER = "FFF2C14E";
const GREY = "FFEBEBE3";
const DEEP = "FF1D6B2E";

const STATUS_FILL: Record<string, string> = { CONFIRMED: MINT_TINT, DECLINED: GREY, NO_RESPONSE: GREY, ESCALATED: AMBER, IN_PROGRESS: "FFFFFFFF" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ist = (d: Date | string | null | undefined) => {
  if (!d) return "";
  const t = new Date(d);
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(t);
  return `${p.replace(",", "")} IST`;
};
const dmy = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const rupee = '"₹"#,##0';
const dur = (m: number) => (m < 1 ? "under a minute" : m === 1 ? "1 minute" : m < 60 ? `${m} minutes` : `${Math.floor(m / 60)} h ${m % 60} min`);

export const displayStatus = (s: string) => (s === "QUEUED" || s === "AWAITING" ? "IN_PROGRESS" : s);

const thin = { style: "thin" as const, color: { argb: "FFE4E4D8" } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

function headerRow(ws: ExcelJS.Worksheet, row: number, labels: string[]) {
  const r = ws.getRow(row);
  labels.forEach((l, i) => {
    const c = r.getCell(i + 1);
    c.value = l;
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
    c.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  });
  r.height = 26;
}

export async function buildFounderReport(runId: string): Promise<{ buffer: Buffer; fileName: string } | null> {
  await ensureSettings();
  const run = (await query(`SELECT * FROM runs WHERE id=$1`, [runId])).rows[0];
  if (!run || run.status === "REJECTED") return null;
  const invs = (
    await query(
      `SELECT i.*, cr.code AS creator_code, cr.name AS creator_name, cr.email AS creator_email, cr.niche, cr.standard_fee, cr.max_fee
       FROM invitations i JOIN creators cr ON cr.id=i.creator_id WHERE i.run_id=$1 ORDER BY i.invite_code`,
      [runId],
    )
  ).rows;
  const mail = (
    await query(
      `SELECT kind, count(*)::int AS n FROM messages WHERE run_id=$1 AND direction='out' AND send_state='sent' GROUP BY kind`,
      [runId],
    )
  ).rows;
  const sentOf = (k: string) => mail.find((m) => m.kind === k)?.n ?? 0;
  const creatorMails = mail.filter((m) => !["ESCALATION"].includes(m.kind)).reduce((a, m) => a + m.n, 0);
  const sums = (await query(`SELECT sent_at FROM summary_sends WHERE run_id=$1 AND send_state='sent' ORDER BY sent_at DESC`, [runId])).rows;
  const terms = cfg().contract;

  const n = invs.length;
  const wb = new ExcelJS.Workbook();
  wb.creator = "GlowLeaf";
  wb.created = new Date();
  wb.title = `GlowLeaf founder summary: ${run.campaign}`;
  wb.calcProperties = { fullCalcOnLoad: true }; // Excel recalculates every formula when the file is opened

  /* ---------------------------------------------------------------- Creators (built first: the summary formulas point at it) */
  // tab order = the order a founder reads them in
  const ws = wb.addWorksheet("Founder summary", { views: [{ showGridLines: false }] });
  const cs = wb.addWorksheet("Creators", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  const ex = wb.addWorksheet("Exceptions", { views: [{ state: "frozen", ySplit: 1 }] });
  const pay = wb.addWorksheet("Payments to plan", { views: [{ state: "frozen", ySplit: 1 }] });
  const first = 2;
  const last = Math.max(first, n + 1);
  headerRow(cs, 1, ["Invite ID", "Creator", "Email", "Niche", "Status", "Usual fee", "Approved max", "Agreed fee", "Agreed vs usual", "What happened", "Last activity", "Needs a human?"]);
  invs.forEach((i, idx) => {
    const r = idx + 2;
    const status = displayStatus(i.status);
    const row = cs.getRow(r);
    const needs = i.escalation_reason ? `${i.escalation_reason}${i.handled ? " (handled by the manager)" : " (waiting for the manager)"}` : "";
    row.values = [
      i.invite_code,
      i.creator_name,
      i.creator_email,
      i.niche ?? "",
      status,
      i.standard_fee,
      i.max_fee,
      status === "CONFIRMED" ? i.agreed_fee : null,
      status === "CONFIRMED" && i.agreed_fee != null ? { formula: `H${r}-F${r}`, result: i.agreed_fee - i.standard_fee } : null,
      i.outcome_reason ?? (status === "IN_PROGRESS" ? "Still being chased." : ""),
      ist(i.last_activity_at),
      needs,
    ];
    row.alignment = { vertical: "top", wrapText: true };
    ["A", "B", "C", "D", "E", "J", "K", "L"].forEach((c) => (row.getCell(c).border = box));
    for (const c of ["F", "G", "H", "I"]) {
      row.getCell(c).numFmt = rupee;
      row.getCell(c).border = box;
    }
    const st = row.getCell("E");
    st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: STATUS_FILL[status] ?? "FFFFFFFF" } };
    st.font = { bold: true };
    if (status === "CONFIRMED") row.getCell("H").font = { bold: true, color: { argb: DEEP } };
  });
  [11, 22, 30, 18, 14, 12, 14, 12, 14, 62, 22, 40].forEach((w, i) => (cs.getColumn(i + 1).width = w));
  cs.autoFilter = { from: "A1", to: `L${last}` };

  /* ---------------------------------------------------------------- Founder summary */
  wb.views = [{ activeTab: 0, firstSheet: 0, lastSheet: 3, visibility: "visible", x: 0, y: 0, width: 20000, height: 20000 } as any];
  ws.columns = [{ width: 44 }, { width: 22 }, { width: 62 }];
  const title = ws.getCell("A1");
  title.value = "GlowLeaf: creator outreach summary";
  title.font = { bold: true, size: 20, color: { argb: INK } };
  ws.mergeCells("A1:C1");
  ws.getRow(1).height = 34;
  ws.getCell("A2").value = `${run.campaign}   |   run started ${ist(run.uploaded_at)}   |   report generated ${ist(new Date())}`;
  ws.getCell("A2").font = { color: { argb: "FF5C6155" }, size: 11 };
  ws.mergeCells("A2:C2");
  ws.getCell("A3").value = "Internal. Contains approved maximum fees: do not forward to creators.";
  ws.getCell("A3").font = { italic: true, color: { argb: "FF8A2D0B" }, size: 10 };
  ws.mergeCells("A3:C3");

  const cnt = (s: string) => invs.filter((i) => displayStatus(i.status) === s).length;
  const confirmed = invs.filter((i) => i.status === "CONFIRMED");
  const committed = confirmed.reduce((a, i) => a + (i.agreed_fee ?? 0), 0);
  const ceiling = confirmed.reduce((a, i) => a + i.max_fee, 0);
  const usual = confirmed.reduce((a, i) => a + i.standard_fee, 0);
  const above = confirmed.filter((i) => (i.agreed_fee ?? 0) > i.max_fee).length;
  const openEsc = invs.filter((i) => i.status === "ESCALATED" && !i.handled).length;
  const done = run.completed_at ? new Date(run.completed_at) : null;
  const mins = done ? Math.round((done.getTime() - new Date(run.uploaded_at).getTime()) / 60000) : null;
  const within = mins == null ? "In progress" : mins <= 120 ? "Yes" : "No";
  const rng = (col: string) => `Creators!${col}${first}:${col}${last}`;

  let row = 5;
  const section = (t: string) => {
    const c = ws.getCell(`A${row}`);
    c.value = t.toUpperCase();
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    ["A", "B", "C"].forEach((col) => (ws.getCell(`${col}${row}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } }));
    ws.getRow(row).height = 22;
    row++;
  };
  const kpi = (label: string, value: ExcelJS.CellValue, note = "", fmt?: string) => {
    const a = ws.getCell(`A${row}`);
    const b = ws.getCell(`B${row}`);
    const c = ws.getCell(`C${row}`);
    a.value = label;
    b.value = value;
    c.value = note;
    a.font = { size: 11 };
    b.font = { bold: true, size: 13 };
    b.alignment = { horizontal: "right" };
    c.font = { size: 10, color: { argb: "FF5C6155" } };
    c.alignment = { wrapText: true, vertical: "middle" };
    if (fmt) b.numFmt = fmt;
    ["A", "B", "C"].forEach((col) => {
      const x = ws.getCell(`${col}${row}`);
      x.border = { bottom: thin };
      x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAPER } };
    });
    row++;
  };

  section("Outcome");
  kpi("Creators invited", { formula: `COUNTA(${rng("A")})`, result: n });
  kpi("Confirmed", { formula: `COUNTIF(${rng("E")},"CONFIRMED")`, result: cnt("CONFIRMED") }, "Said a clear yes to a specific fee");
  kpi("Declined", { formula: `COUNTIF(${rng("E")},"DECLINED")`, result: cnt("DECLINED") }, "Said no, asked above the approved maximum twice, or asked not to be contacted");
  kpi("No response", { formula: `COUNTIF(${rng("E")},"NO_RESPONSE")`, result: cnt("NO_RESPONSE") }, "Never replied, even after one reminder (or the email bounced)");
  kpi("Escalated to the manager", { formula: `COUNTIF(${rng("E")},"ESCALATED")`, result: cnt("ESCALATED") }, "Asked for something outside the brief, e.g. exclusivity or ad rights");
  kpi("Still in progress", { formula: `COUNTIF(${rng("E")},"IN_PROGRESS")`, result: cnt("IN_PROGRESS") });
  kpi("Confirmation rate", { formula: `IFERROR(B7/B6,0)`, result: n ? confirmed.length / n : 0 }, "Confirmed creators out of everyone invited", "0%");

  row++;
  section("Money");
  const moneyStart = row;
  kpi("Total committed to creators", { formula: `SUM(${rng("H")})`, result: committed }, "Sum of agreed fees for confirmed creators", rupee);
  kpi("Average fee per confirmed creator", { formula: `IFERROR(AVERAGE(${rng("H")}),0)`, result: confirmed.length ? Math.round(committed / confirmed.length) : 0 }, "", rupee);
  kpi("Highest agreed fee", { formula: `MAX(${rng("H")})`, result: Math.max(0, ...confirmed.map((i) => i.agreed_fee ?? 0)) }, "", rupee);
  kpi("Approved maximum for those creators", { formula: `SUMIF(${rng("E")},"CONFIRMED",${rng("G")})`, result: ceiling }, "The most you had approved across confirmed creators", rupee);
  kpi("Kept below the approved maximum", { formula: `B${moneyStart + 3}-B${moneyStart}`, result: ceiling - committed }, "Approved maximum minus what was actually agreed", rupee);
  kpi("Agreed vs usual fees", { formula: `B${moneyStart}-SUMIF(${rng("E")},"CONFIRMED",${rng("F")})`, result: committed - usual }, "Positive = paid more than the usual fees (creators who negotiated up within the cap)", rupee);
  kpi("Deals above an approved maximum", { formula: `SUMPRODUCT(--(${rng("H")}>${rng("G")}))`, result: above }, "Should always be 0. GlowLeaf never agrees beyond the approved maximum.");

  row++;
  section("Speed and effort");
  kpi("Run started", ist(run.uploaded_at));
  kpi("Run finished", done ? ist(done) : "Still running");
  kpi("Time to finish", mins == null ? "In progress" : dur(mins), "Before: about 9 days of back-and-forth by email");
  kpi("Inside the 2-hour target", within);
  kpi("Emails sent to creators", creatorMails, `Offers ${sentOf("OPENER")}, reminders ${sentOf("REMINDER")}, counters ${sentOf("COUNTER")}, confirmations ${sentOf("ACCEPT")}, other ${Math.max(0, creatorMails - sentOf("OPENER") - sentOf("REMINDER") - sentOf("COUNTER") - sentOf("ACCEPT"))}`);
  kpi("Escalation emails to the manager", sentOf("ESCALATION"));
  kpi("Summary email to the manager", sums.length ? `Sent ${ist(sums[0].sent_at)}` : "Not sent yet");

  row++;
  section("Needs a human");
  kpi("Open escalations", openEsc, openEsc ? "Waiting for the manager to reply to the creator" : "Nothing is waiting");

  row++;
  section("The short version");
  const lines: string[] = [];
  lines.push(`${confirmed.length} of ${n} creators confirmed${n ? ` (${Math.round((confirmed.length / n) * 100)}%)` : ""}, with ₹${committed.toLocaleString("en-IN")} committed.`);
  lines.push(above === 0 ? "No deal went above an approved maximum." : `${above} ${above === 1 ? "deal is" : "deals are"} above an approved maximum. Please review.`);
  if (confirmed.length) lines.push(`That is ₹${Math.max(0, ceiling - committed).toLocaleString("en-IN")} below the combined approved maximum for those creators.`);
  if (cnt("ESCALATED")) lines.push(`${cnt("ESCALATED")} ${cnt("ESCALATED") === 1 ? "request was" : "requests were"} outside the brief; ${openEsc} still ${openEsc === 1 ? "needs" : "need"} a decision from the manager.`);
  if (cnt("DECLINED") + cnt("NO_RESPONSE")) lines.push(`${cnt("DECLINED")} declined and ${cnt("NO_RESPONSE")} did not respond. Reasons are on the Exceptions sheet.`);
  if (cnt("IN_PROGRESS")) lines.push(`${cnt("IN_PROGRESS")} ${cnt("IN_PROGRESS") === 1 ? "creator is" : "creators are"} still being chased, so these numbers will change.`);
  if (mins != null) lines.push(`The run took ${dur(mins)}.`);
  for (const l of lines) {
    const c = ws.getCell(`A${row}`);
    c.value = `•  ${l}`;
    c.alignment = { wrapText: true, vertical: "top" };
    ws.mergeCells(`A${row}:C${row}`);
    ws.getRow(row).height = l.length > 110 ? 32 : 20;
    row++;
  }

  /* ---------------------------------------------------------------- Exceptions */
  headerRow(ex, 1, ["Invite ID", "Creator", "Status", "Why, in plain words", "What the creator asked for", "Manager action"]);
  const exc = invs.filter((i) => !["CONFIRMED", "QUEUED", "AWAITING"].includes(i.status) || i.escalation_reason);
  exc.forEach((i, idx) => {
    const status = displayStatus(i.status);
    const r = ex.getRow(idx + 2);
    r.values = [
      i.invite_code,
      i.creator_name,
      status,
      i.outcome_reason ?? "",
      i.escalation_quote ? `“${String(i.escalation_quote).replace(/\s+/g, " ").slice(0, 400)}”` : i.escalation_reason ?? "",
      i.escalation_reason ? (i.handled ? "Handled by the manager" : "Waiting for the manager") : "None needed",
    ];
    r.alignment = { vertical: "top", wrapText: true };
    r.eachCell((c) => (c.border = box));
    const st = r.getCell("C");
    st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: STATUS_FILL[status] ?? "FFFFFFFF" } };
    st.font = { bold: true };
  });
  if (!exc.length) ex.getCell("A2").value = "No exceptions: every creator confirmed or is still being chased.";
  [11, 22, 14, 70, 50, 26].forEach((w, i) => (ex.getColumn(i + 1).width = w));

  /* ---------------------------------------------------------------- Payments to plan */
  headerRow(pay, 1, ["Invite ID", "Creator", "Agreed fee", "Advance due on confirmation", "Balance due", "Post goes live by", "Balance due by", "Send invoice to"]);
  confirmed.forEach((i, idx) => {
    const r = idx + 2;
    const fee = i.agreed_fee ?? 0;
    const adv = Math.round((fee * Math.min(100, terms.advancePercent)) / 100);
    const dl = /^(\d{4})-(\d{2})-(\d{2})/.exec(i.post_deadline);
    const live = dl ? new Date(Date.UTC(+dl[1], +dl[2] - 1, +dl[3])) : null;
    const due = live ? new Date(live.getTime() + terms.paymentDays * 86400000) : null;
    const row = pay.getRow(r);
    row.values = [
      i.invite_code,
      i.creator_name,
      fee,
      adv,
      { formula: `C${r}-D${r}`, result: fee - adv },
      live ? dmy(live) : i.post_deadline,
      due ? dmy(due) : "",
      i.manager_email,
    ];
    for (const c of ["C", "D", "E"]) row.getCell(c).numFmt = rupee;
    row.eachCell((c) => (c.border = box));
  });
  if (confirmed.length) {
    const t = confirmed.length + 2;
    pay.getRow(t).values = ["Total", "", { formula: `SUM(C2:C${t - 1})`, result: committed }, { formula: `SUM(D2:D${t - 1})`, result: confirmed.reduce((a, i) => a + Math.round(((i.agreed_fee ?? 0) * Math.min(100, terms.advancePercent)) / 100), 0) }, { formula: `SUM(E2:E${t - 1})`, result: 0 }];
    pay.getRow(t).font = { bold: true };
    for (const c of ["C", "D", "E"]) pay.getRow(t).getCell(c).numFmt = rupee;
    const tr = pay.getRow(t);
    tr.getCell("E").value = { formula: `SUM(E2:E${t - 1})`, result: committed - confirmed.reduce((a, i) => a + Math.round(((i.agreed_fee ?? 0) * Math.min(100, terms.advancePercent)) / 100), 0) };
    tr.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MINT_TINT } }));
  } else pay.getCell("A2").value = "No confirmed creators yet.";
  pay.addRow([]);
  pay.addRow([`Terms used: ${terms.advancePercent ? `${terms.advancePercent}% advance on confirmation, ` : "no advance, "}balance within ${terms.paymentDays} days of the post going live (set in GlowLeaf Settings).`]);
  [11, 22, 14, 26, 14, 18, 18, 30].forEach((w, i) => (pay.getColumn(i + 1).width = w));

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const safe = String(run.campaign).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "run";
  const day = new Date().toISOString().slice(0, 10);
  return { buffer: buf, fileName: `GlowLeaf-founder-summary-${safe}-${day}.xlsx` };
}
