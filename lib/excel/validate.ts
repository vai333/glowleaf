// Parse + validate the roster workbook. ANY error blocks the whole run (nothing is ever sent).
// All errors are collected and reported together, each naming sheet, row and field.

import ExcelJS from "exceljs";
import { cfg } from "../config.ts";

export type VError = { code: string; sheet: string | null; row: number | null; field: string | null; message: string; table?: "creators" | "invitations" | null };

export type CreatorRow = { code: string; name: string; email: string; niche: string; standardFee: number; maxFee: number };
export type InvitationRow = {
  inviteCode: string;
  creatorCode: string;
  campaign: string;
  product: string;
  deliverable: string;
  postDeadline: string;
  managerEmail: string;
};
export type Parsed = { creators: CreatorRow[]; invitations: InvitationRow[]; campaign: string; warnings: string[] };
export type ValidateResult = { ok: true; data: Parsed } | { ok: false; errors: VError[] };

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const CREATOR_SHEETS = ["creators", "creator", "creatorlist", "creatorroster", "roster", "creatorslist"];
const INVITE_SHEETS = ["invitations", "invitation", "invites", "invite", "invitationlist", "invitationslist"];

export const CREATOR_SPEC: Record<string, string[]> = {
  id: ["id", "creatorid", "creatorcode", "cid"],
  name: ["name", "creatorname", "fullname"],
  email: ["email", "emailid", "emailaddress", "mail", "creatoremail"],
  niche: ["niche", "category", "vertical"],
  standard: ["standardfee", "standardrate", "standard", "stdfee", "rate", "fee", "normalfee", "usualfee"],
  max: ["maxfee", "maxapprovedfee", "maximumfee", "maximumapprovedfee", "maxrate", "approvedmax", "approvedmaximum", "maxapproved", "cap", "approvedcap"],
};
export const INVITE_SPEC: Record<string, string[]> = {
  id: ["inviteid", "invitationid", "id", "invite", "invitation"],
  creator: ["creator", "creatorid", "creatorref", "creatorname", "creatorcode"],
  campaign: ["campaign", "campaignname"],
  product: ["product", "productname"],
  campaignProduct: ["campaignproduct", "campaignandproduct", "campaignproductname"],
  deliverable: ["deliverable", "deliverables", "expecteddeliverable", "expecteddeliverables", "whattodeliver", "deliverableexpected"],
  deadline: ["postingdeadline", "deadline", "postdeadline", "postby", "postingdate", "postdate"],
  manager: ["brandmanageremail", "manageremail", "brandmanager", "reportto", "reporttoemail", "managermail", "brandmanagermail"],
};

const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/;

export type Cell = { value: string; formula: boolean; raw: unknown; isNumber: boolean };

export function readCell(c: ExcelJS.Cell): Cell {
  const v = c.value as any;
  if (v == null) return { value: "", formula: false, raw: null, isNumber: false };
  if (typeof v === "object" && ("formula" in v || "sharedFormula" in v)) return { value: v.result != null ? String(v.result) : "", formula: true, raw: v, isNumber: false };
  if (v instanceof Date) return { value: v.toISOString().slice(0, 10), formula: false, raw: v, isNumber: false };
  if (typeof v === "object" && Array.isArray(v.richText)) return { value: v.richText.map((r: any) => r.text).join(""), formula: false, raw: v, isNumber: false };
  if (typeof v === "object" && "text" in v) return { value: String(v.text ?? ""), formula: false, raw: v, isNumber: false };
  if (typeof v === "object" && "result" in v) return { value: String(v.result), formula: false, raw: v, isNumber: false };
  return { value: String(v).replace(/[​-‍﻿]/g, "").replace(/ /g, " ").trim(), formula: false, raw: v, isNumber: typeof v === "number" };
}

function parseFee(c: Cell): { n: number | null; why?: string } {
  if (c.isNumber) {
    const n = c.raw as number;
    if (!Number.isInteger(n)) return { n: null, why: "isn't a whole rupee amount" };
    return { n };
  }
  let s = c.value.toLowerCase().replace(/₹|rs\.?|inr|\/-|,|\s/g, "");
  if (!s) return { n: null, why: "is blank" };
  let mult = 1;
  if (/k$/.test(s)) {
    mult = 1000;
    s = s.slice(0, -1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return { n: null, why: "isn't a whole rupee amount" };
  const n = parseFloat(s) * mult;
  if (!Number.isInteger(n)) return { n: null, why: "isn't a whole rupee amount" };
  return { n };
}

export function headerMap(ws: ExcelJS.Worksheet, spec: Record<string, string[]>) {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const cols: Record<string, number> = {};
    const seenHeaders: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const h = norm(readCell(cell).value);
      if (!h) return;
      seenHeaders.push(String(readCell(cell).value));
      for (const [key, syns] of Object.entries(spec)) {
        if (cols[key] == null && syns.includes(h)) cols[key] = col;
      }
    });
    if (seenHeaders.length >= 2 && Object.keys(cols).length >= 2) return { headerRow: r, cols, seen: seenHeaders };
    if (seenHeaders.length >= 2) {
      // first non-empty row is the header even if it matched few columns
      return { headerRow: r, cols, seen: seenHeaders };
    }
  }
  return { headerRow: 1, cols: {} as Record<string, number>, seen: [] as string[] };
}

/** Find the creators and invitations sheets: 1) by name (exact, then "contains"), 2) by the headings inside.
 *  The heading fallback matters for Apple Numbers, where tables arrive as "Sheet 1", "Sheet 1_1", ... */
export function locateSheets(wb: ExcelJS.Workbook): { cs?: ExcelJS.Worksheet; is?: ExcelJS.Worksheet } {
  const sheetByName = (names: string[]) =>
    wb.worksheets.find((w) => names.includes(norm(w.name))) ?? wb.worksheets.find((w) => names.some((n) => n.length >= 6 && norm(w.name).includes(n)));
  const headScore = (w: ExcelJS.Worksheet, spec: Record<string, string[]>) => Object.keys(headerMap(w, spec).cols).length;
  const byHeadings = (spec: Record<string, string[]>, min: number, not?: ExcelJS.Worksheet) => {
    let best: ExcelJS.Worksheet | undefined;
    let top = 0;
    for (const w of wb.worksheets) {
      if (w === not) continue;
      const sc = headScore(w, spec);
      if (sc > top) {
        top = sc;
        best = w;
      }
    }
    return top >= min ? best : undefined;
  };
  const cs = sheetByName(CREATOR_SHEETS) ?? byHeadings(CREATOR_SPEC, 4);
  const is = sheetByName(INVITE_SHEETS) ?? byHeadings(INVITE_SPEC, 4, cs);
  return { cs, is };
}

export async function validateWorkbook(buf: Buffer, fileName: string): Promise<ValidateResult> {
  const c = cfg();
  const errors: VError[] = [];
  // which of the two lists an error belongs to (the sheet may be called anything, e.g. "Sheet 1_1" in Numbers)
  const names = { c: "", i: "" };
  const tableOf = (sheet: string | null): "creators" | "invitations" | null =>
    !sheet ? null : sheet === names.c || sheet === "Creators" ? "creators" : sheet === names.i || sheet === "Invitations" ? "invitations" : null;
  const E = (code: string, sheet: string | null, row: number | null, field: string | null, message: string) =>
    errors.push({ code, sheet, row, field, message, table: tableOf(sheet) });

  // --- file gate
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  if (ext !== "xlsx") {
    E("E01", null, null, null, `The file must be an Excel .xlsx file (got .${ext || "unknown"}).`);
    return { ok: false, errors };
  }
  if (buf.length > c.maxFileBytes) {
    E("E02", null, null, null, `The file is larger than ${Math.round(c.maxFileBytes / 1024 / 1024)} MB.`);
    return { ok: false, errors };
  }
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    E("E03", null, null, null, "The file could not be read as an Excel workbook (it may be corrupted or password-protected).");
    return { ok: false, errors };
  }
  if (buf.includes(Buffer.from("vbaProject.bin"))) {
    E("E04", null, null, null, "Macros are not allowed in the roster file. Please save it as a plain .xlsx.");
    return { ok: false, errors };
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as any);
  } catch {
    E("E03", null, null, null, "The file could not be read as an Excel workbook (it may be corrupted or password-protected).");
    return { ok: false, errors };
  }

  const sheetNames = wb.worksheets.map((w) => w.name);
  const { cs, is } = locateSheets(wb);
  if (cs) names.c = cs.name;
  if (is) names.i = is.name;
  if (!cs) E("E05", "Creators", null, null, `Required sheet "Creators" was not found. Sheets in your file: ${sheetNames.map((n) => `"${n}"`).join(", ") || "none"}.`);
  if (!is) E("E05", "Invitations", null, null, `Required sheet "Invitations" was not found. Sheets in your file: ${sheetNames.map((n) => `"${n}"`).join(", ") || "none"}.`);
  if (!cs || !is) return { ok: false, errors };
  for (const ws of [cs, is]) {
    if ((ws as any).state === "veryHidden") E("E05", ws.name, null, null, `Sheet "${ws.name}" is hidden by Excel. Please unhide it.`);
  }
  if (cs.rowCount > c.maxRows + 1 || is.rowCount > c.maxRows + 1) {
    E("E22", cs.rowCount > is.rowCount ? cs.name : is.name, null, null, `A sheet has more than ${c.maxRows} rows. Please split the upload.`);
    return { ok: false, errors };
  }

  // --- headers
  const ch = headerMap(cs, CREATOR_SPEC);
  const ih = headerMap(is, INVITE_SPEC);
  const need = (sheet: string, cols: Record<string, number>, req: Array<[string, string]>) => {
    for (const [key, label] of req) if (cols[key] == null) E("E06", sheet, null, label, `Sheet "${sheet}" is missing the column "${label}".`);
  };
  need(cs.name, ch.cols, [["id", "Creator ID"], ["name", "Name"], ["email", "Email"], ["standard", "Standard Fee"], ["max", "Max Approved Fee"]]);
  const hasCampaignCol = ih.cols.campaign != null || ih.cols.campaignProduct != null;
  need(is.name, ih.cols, [["id", "Invite ID"], ["creator", "Creator"], ["deliverable", "Deliverable"], ["deadline", "Posting Deadline"], ["manager", "Brand Manager Email"]]);
  if (!hasCampaignCol) E("E06", is.name, null, "Campaign", `Sheet "${is.name}" is missing the column "Campaign".`);
  // "Product" is optional: the official template has only a Campaign column, so the campaign names the product.
  if (errors.length) return { ok: false, errors };

  // --- read creators (all rows), validate only the ones that are invited (below)
  type CRaw = { row: number; code: Cell; name: Cell; email: Cell; niche: string; std: Cell; max: Cell };
  const craws: CRaw[] = [];
  for (let r = ch.headerRow + 1; r <= cs.rowCount; r++) {
    const row = cs.getRow(r);
    const get = (k: string) => (ch.cols[k] ? readCell(row.getCell(ch.cols[k])) : { value: "", formula: false, raw: null, isNumber: false });
    const o: CRaw = { row: r, code: get("id"), name: get("name"), email: get("email"), niche: get("niche").value, std: get("standard"), max: get("max") };
    if (![o.code, o.name, o.email, o.std, o.max].some((x) => x.value) && !o.niche) continue;
    craws.push(o);
  }
  if (!craws.length) E("E07", cs.name, null, null, `Sheet "${cs.name}" has no creators.`);

  type IRaw = { row: number; id: Cell; creator: Cell; campaign: string; product: string; deliverable: Cell; deadline: Cell; manager: Cell };
  const iraws: IRaw[] = [];
  for (let r = ih.headerRow + 1; r <= is.rowCount; r++) {
    const row = is.getRow(r);
    const get = (k: string) => (ih.cols[k] ? readCell(row.getCell(ih.cols[k])) : { value: "", formula: false, raw: null, isNumber: false });
    let campaign = get("campaign").value;
    let product = get("product").value;
    const cp = get("campaignProduct").value;
    if (cp) {
      const parts = cp.split(/\s*[\/|–—:-]\s*/);
      if (!campaign) campaign = parts[0] || cp;
      if (!product) product = parts.slice(1).join(" - ") || parts[0] || cp;
    }
    const o: IRaw = { row: r, id: get("id"), creator: get("creator"), campaign, product, deliverable: get("deliverable"), deadline: get("deadline"), manager: get("manager") };
    if (![o.id, o.creator, o.deliverable, o.deadline, o.manager].some((x) => x.value) && !campaign && !product) continue;
    iraws.push(o);
  }
  if (!iraws.length) E("E07", is.name, null, null, `Sheet "${is.name}" has no invitations.`);

  // --- creators: duplicate ids
  const byCode = new Map<string, CRaw[]>();
  for (const cr of craws) {
    const k = cr.code.value.toLowerCase();
    if (!k) continue;
    byCode.set(k, [...(byCode.get(k) || []), cr]);
  }
  for (const [k, list] of byCode) {
    if (list.length > 1) E("E13", cs.name, list[1].row, "Creator ID", `Creator ID ${list[0].code.value} appears on rows ${list.map((x) => x.row).join(" and ")}.`);
    void k;
  }

  // --- invitations: resolve creator
  const byName = new Map<string, CRaw>();
  const byEmail = new Map<string, CRaw>();
  for (const cr of craws) {
    if (cr.name.value) byName.set(cr.name.value.toLowerCase(), cr);
    if (cr.email.value) byEmail.set(cr.email.value.toLowerCase(), cr);
  }
  const inviteIds = new Map<string, number[]>();
  const creatorUse = new Map<CRaw, number[]>();
  const resolved = new Map<number, CRaw>();
  for (const iv of iraws) {
    const need1 = (cell: Cell, field: string, label: string) => {
      if (cell.formula) E("E18", is.name, iv.row, field, `Sheet "${is.name}", row ${iv.row}, "${field}": formulas aren't supported. Please paste the value.`);
      else if (!cell.value) E("E08", is.name, iv.row, field, `Sheet "${is.name}", row ${iv.row}, "${field}" is blank${label ? ` (${label})` : ""}.`);
    };
    need1(iv.id, "Invite ID", "");
    need1(iv.creator, "Creator", "");
    need1(iv.deliverable, "Deliverable", "");
    need1(iv.deadline, "Posting Deadline", "");
    if (!iv.campaign) E("E08", is.name, iv.row, "Campaign", `Sheet "${is.name}", row ${iv.row}, "Campaign" is blank.`);
    if (iv.id.value) inviteIds.set(iv.id.value.toLowerCase(), [...(inviteIds.get(iv.id.value.toLowerCase()) || []), iv.row]);
    // manager email
    if (!iv.manager.value) E("E20", is.name, iv.row, "Brand Manager Email", `Sheet "${is.name}", row ${iv.row}: the invitation has no brand manager email, so there is nobody to report to.`);
    else if (!EMAIL_RE.test(iv.manager.value)) E("E20", is.name, iv.row, "Brand Manager Email", `Sheet "${is.name}", row ${iv.row}, "Brand Manager Email": "${iv.manager.value}" isn't a valid email address.`);
    // creator link
    const key = iv.creator.value.toLowerCase();
    if (key) {
      const hit = byCode.get(key)?.[0] || byName.get(key) || byEmail.get(key);
      if (!hit) E("E15", is.name, iv.row, "Creator", `Sheet "${is.name}", row ${iv.row}: creator "${iv.creator.value}" is not on the Creators sheet.`);
      else {
        resolved.set(iv.row, hit);
        creatorUse.set(hit, [...(creatorUse.get(hit) || []), iv.row]);
      }
    }
  }
  for (const iv of iraws) {
    const idv = iv.id.value;
    if (idv && !iv.id.formula && !/^INV-[A-Za-z0-9_-]{1,40}$/i.test(idv))
      E("E25", is.name, iv.row, "Invite ID", `Sheet "${is.name}", row ${iv.row}, "Invite ID": "${idv.slice(0, 40)}" isn't in the INV-001 format (INV-, then letters, digits, - or _ only).`);
  }
  for (const [, rows] of inviteIds) {
    if (rows.length > 1) {
      const code = iraws.find((x) => x.row === rows[0])!.id.value;
      E("E14", is.name, rows[1], "Invite ID", `Invite ID ${code} appears on rows ${rows.join(" and ")}.`);
    }
  }
  for (const [cr, rows] of creatorUse) {
    if (rows.length > 1) E("E16", is.name, rows[1], "Creator", `Creator ${cr.code.value || cr.name.value} is invited more than once (rows ${rows.join(" and ")}).`);
  }

  // --- invited creators: complete + sane
  const usedEmails = new Map<string, number[]>();
  for (const cr of creatorUse.keys()) {
    const sh = cs.name;
    const f = (field: string, msg: string, code: string) => E(code, sh, cr.row, field, `Sheet "${sh}", row ${cr.row}, "${field}" ${msg}`);
    if (!cr.code.value) f("Creator ID", "is blank.", "E08");
    if (!cr.name.value) f("Name", "is blank.", "E08");
    if (cr.email.formula) f("Email", "contains a formula. Please paste the value.", "E18");
    else if (!cr.email.value) f("Email", `is blank for ${cr.name.value || cr.code.value}, so they cannot be reached.`, "E08");
    else if (!EMAIL_RE.test(cr.email.value)) f("Email", `"${cr.email.value}" isn't a valid email address.`, "E12");
    else usedEmails.set(cr.email.value.toLowerCase(), [...(usedEmails.get(cr.email.value.toLowerCase()) || []), cr.row]);
    for (const [cell, label, key] of [[cr.std, "Standard Fee", "std"], [cr.max, "Max Approved Fee", "max"]] as const) {
      if (cell.formula) f(label, "contains a formula. Please paste the value.", "E18");
      else {
        const p = parseFee(cell);
        if (p.n == null) f(label, `${cell.value ? `"${cell.value}" ` : ""}${p.why}.`, p.why === "is blank" ? "E08" : "E09");
        else if (p.n <= 0) f(label, "must be greater than 0.", "E10");
        void key;
      }
    }
    const sp = parseFee(cr.std);
    const mp = parseFee(cr.max);
    if (sp.n != null && mp.n != null && sp.n > 0 && mp.n > 0 && sp.n > mp.n)
      f("Standard Fee", `${sp.n} is higher than the Max Approved Fee ${mp.n}.`, "E11");
  }
  for (const [email, rows] of usedEmails) {
    if (rows.length > 1) E("E17", cs.name, rows[1], "Email", `Two invited creators share the email ${email} (rows ${rows.join(" and ")}).`);
  }

  if (errors.length) return { ok: false, errors };

  // --- build clean data
  const creators: CreatorRow[] = [];
  const invitations: InvitationRow[] = [];
  const seenCreator = new Set<CRaw>();
  for (const iv of iraws) {
    const cr = resolved.get(iv.row)!;
    if (!seenCreator.has(cr)) {
      seenCreator.add(cr);
      creators.push({
        code: cr.code.value,
        name: cr.name.value,
        email: cr.email.value.toLowerCase(),
        niche: cr.niche,
        standardFee: parseFee(cr.std).n!,
        maxFee: parseFee(cr.max).n!,
      });
    }
    invitations.push({
      inviteCode: iv.id.value.toUpperCase(),
      creatorCode: cr.code.value,
      campaign: iv.campaign,
      product: iv.product || iv.campaign,
      deliverable: iv.deliverable.value,
      postDeadline: iv.deadline.value,
      managerEmail: iv.manager.value.toLowerCase(),
    });
  }
  const counts = new Map<string, number>();
  for (const i of invitations) counts.set(i.campaign, (counts.get(i.campaign) || 0) + 1);
  const campaign = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const warnings: string[] = [];
  const notInvited = craws.length - seenCreator.size;
  if (notInvited > 0) warnings.push(`${notInvited} creator${notInvited === 1 ? " is" : "s are"} on the Creators sheet but have no invitation, so they will be skipped.`);
  return { ok: true, data: { creators, invitations, campaign, warnings } };
}
