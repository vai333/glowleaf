// An editable copy of the roster, so problems can be fixed on the website instead of
// re-uploading. extractDraft() reads whatever it can from a file; draftToWorkbook() turns the
// edited cells back into a workbook that goes through the exact same validation.

import ExcelJS from "exceljs";
import { buildWorkbook } from "./build.ts";
import { CREATOR_SPEC, INVITE_SPEC, headerMap, locateSheets, readCell } from "./validate.ts";

export type DraftRow = { row: number | null; cells: string[] };
export type DraftTable = { headers: string[]; rows: DraftRow[]; found: boolean };
export type Draft = { creators: DraftTable; invitations: DraftTable };

export const CREATOR_COLS: Array<[string, string]> = [
  ["id", "Creator ID"],
  ["name", "Name"],
  ["email", "Email"],
  ["niche", "Niche"],
  ["standard", "Standard Fee"],
  ["max", "Max Approved Fee"],
];
export const INVITE_COLS: Array<[string, string]> = [
  ["id", "Invite ID"],
  ["creator", "Creator"],
  ["campaign", "Campaign"],
  ["product", "Product"],
  ["deliverable", "Deliverable"],
  ["deadline", "Posting Deadline"],
  ["manager", "Brand Manager Email"],
];

const empty = (cols: Array<[string, string]>): DraftTable => ({ headers: cols.map((c) => c[1]), rows: [], found: false });

function readTable(ws: ExcelJS.Worksheet | undefined, spec: Record<string, string[]>, cols: Array<[string, string]>): DraftTable {
  if (!ws) return empty(cols);
  const hm = headerMap(ws, spec);
  const rows: DraftRow[] = [];
  for (let r = hm.headerRow + 1; r <= Math.min(ws.rowCount, 600); r++) {
    const row = ws.getRow(r);
    const cells = cols.map(([key]) => {
      const col = hm.cols[key] ?? (key === "campaign" ? hm.cols.campaignProduct : undefined);
      return col ? readCell(row.getCell(col)).value : "";
    });
    if (cells.every((c) => !c)) continue;
    rows.push({ row: r, cells });
  }
  return { headers: cols.map((c) => c[1]), rows, found: true };
}

export async function extractDraft(buf: Buffer): Promise<Draft | null> {
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const { cs, is } = locateSheets(wb);
    return { creators: readTable(cs, CREATOR_SPEC, CREATOR_COLS), invitations: readTable(is, INVITE_SPEC, INVITE_COLS) };
  } catch {
    return null;
  }
}

export function emptyDraft(): Draft {
  return { creators: empty(CREATOR_COLS), invitations: empty(INVITE_COLS) };
}

type EditedTable = { rows: DraftRow[] };

/** Rebuild a workbook from edited cells. Each row keeps its original row number, so error
 *  messages keep pointing at the same row the person is looking at. */
export async function draftToWorkbook(d: { creators: EditedTable; invitations: EditedTable }): Promise<Buffer> {
  const layout = (rows: DraftRow[], width: number) => {
    let max = 1;
    for (const r of rows) if (r.row && r.row > max) max = r.row;
    const placed = new Map<number, string[]>();
    for (const r of rows) {
      let n = r.row && r.row >= 2 && !placed.has(r.row) ? r.row : ++max;
      if (n > max) max = n;
      placed.set(n, Array.from({ length: width }, (_, i) => String(r.cells[i] ?? "")));
    }
    const out: Array<Array<string | null>> = [];
    for (let n = 2; n <= max; n++) out.push(placed.get(n) ?? Array.from({ length: width }, () => null));
    return out;
  };
  return buildWorkbook({
    creators: { headers: CREATOR_COLS.map((c) => c[1]), rows: layout(d.creators.rows, CREATOR_COLS.length) },
    invitations: { headers: INVITE_COLS.map((c) => c[1]), rows: layout(d.invitations.rows, INVITE_COLS.length) },
  });
}
