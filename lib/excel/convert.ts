// Accept every roster format the manager might have, and normalise it to .xlsx for the validator:
//   Excel (.xlsx, .xls), Apple Numbers (.numbers), Google Sheets (a share link).
// A Google Sheet downloaded from Google as .xlsx works too, since it is simply an Excel file.

import * as XLSX from "xlsx";
import { cfg } from "../config.ts";
import type { VError } from "./validate.ts";

export type Converted = { ok: true; buffer: Buffer; fileName: string; source: "xlsx" | "xls" | "numbers" | "google" } | { ok: false; errors: VError[] };

const err = (code: string, message: string): Converted => ({ ok: false, errors: [{ code, sheet: null, row: null, field: null, message }] });

export const ACCEPTED_TEXT = "Excel (.xlsx or .xls), Apple Numbers (.numbers), or a Google Sheets link";

const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
const isOle = (b: Buffer) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

function viaSheetJs(buf: Buffer, fileName: string, source: "xls" | "numbers"): Converted {
  try {
    const wb = XLSX.read(buf, { type: "buffer", cellDates: true, dense: false });
    if (!wb.SheetNames.length) return err("E03", "The file has no sheets in it. Nothing was sent.");
    const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellDates: true }) as Buffer;
    return { ok: true, buffer: Buffer.from(out), fileName: fileName.replace(/\.[^.]+$/, "") + ".xlsx", source };
  } catch {
    return err("E03", `The ${source === "numbers" ? "Numbers" : "Excel"} file could not be read (it may be corrupted or password-protected). Nothing was sent.`);
  }
}

export function convertUploaded(buf: Buffer, fileName: string): Converted {
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  if (buf.length > cfg().maxFileBytes) return err("E02", "The file is larger than 8 MB. Nothing was sent.");
  if (ext === "xlsx") {
    if (!isZip(buf)) return err("E03", "The file could not be read as an Excel workbook (it may be corrupted or password-protected). Nothing was sent.");
    return { ok: true, buffer: buf, fileName, source: "xlsx" };
  }
  if (ext === "xls") {
    if (!isOle(buf)) return err("E03", "The .xls file could not be read (it may be corrupted or password-protected). Nothing was sent.");
    return viaSheetJs(buf, fileName, "xls");
  }
  if (ext === "numbers") {
    if (!isZip(buf)) return err("E03", "The Numbers file could not be read. Re-export it from Numbers as a .numbers or Excel file. Nothing was sent.");
    return viaSheetJs(buf, fileName, "numbers");
  }
  if (ext === "xlsm") return err("E04", "Macro-enabled workbooks (.xlsm) are not allowed. Please save a plain .xlsx. Nothing was sent.");
  return err("E01", `Unsupported file type${ext ? ` (.${ext})` : ""}. Please upload ${ACCEPTED_TEXT}. Nothing was sent.`);
}

/** Pull the sheet id out of any normal Google Sheets link. Returns null if it is not one. */
export function googleSheetId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com") return null;
  const m = /^\/spreadsheets\/d\/(?:e\/)?([A-Za-z0-9_-]{20,})/.exec(u.pathname);
  return m ? m[1] : null;
}

export async function fetchGoogleSheet(rawUrl: string): Promise<Converted> {
  const id = googleSheetId(rawUrl);
  if (!id) return err("E24", "That doesn't look like a Google Sheets link. Copy the link from the Share button (https://docs.google.com/spreadsheets/d/...). Nothing was sent.");
  const isPublished = /\/spreadsheets\/d\/e\//.test(rawUrl);
  // Host is fixed to docs.google.com; only the validated id is interpolated (no SSRF).
  const url = isPublished
    ? `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=xlsx`
    : `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
    const host = new URL(res.url).hostname;
    if (!/(^|\.)google(usercontent)?\.com$/.test(host)) return err("E24", "Google sent us somewhere unexpected, so we stopped. Nothing was sent.");
    const len = Number(res.headers.get("content-length") || 0);
    if (len > cfg().maxFileBytes) return err("E02", "The Google Sheet is larger than 8 MB. Nothing was sent.");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > cfg().maxFileBytes) return err("E02", "The Google Sheet is larger than 8 MB. Nothing was sent.");
    if (!res.ok || !isZip(buf)) {
      return err(
        "E24",
        "We couldn't open that Google Sheet. In Google Sheets press Share, set General access to \"Anyone with the link\" (Viewer), then paste the link again. Nothing was sent.",
      );
    }
    return { ok: true, buffer: buf, fileName: `google-sheet-${id.slice(0, 8)}.xlsx`, source: "google" };
  } catch {
    return err("E24", "We couldn't reach Google Sheets just now. Check the link and try again. Nothing was sent.");
  }
}
