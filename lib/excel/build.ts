// Build roster workbooks: the downloadable template and the sample/test files.

import ExcelJS from "exceljs";

export type SheetData = { headers: string[]; rows: Array<Array<string | number | null>> };

export const CREATOR_HEADERS = ["Creator ID", "Name", "Email", "Niche", "Standard Fee", "Max Approved Fee"];
export const INVITE_HEADERS = ["Invite ID", "Creator", "Campaign", "Product", "Deliverable", "Posting Deadline", "Brand Manager Email"];

export async function buildWorkbook(opts: {
  creators?: SheetData | null;
  invitations?: SheetData | null;
  creatorsName?: string;
  invitationsName?: string;
  notes?: boolean;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const add = (name: string, data: SheetData, feeCols: number[] = []) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.addRow(data.headers).font = { bold: true };
    data.rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((col, i) => {
      col.width = Math.max(14, String(data.headers[i] ?? "").length + 4);
    });
    for (const ci of feeCols) ws.getColumn(ci).numFmt = "#,##0";
    return ws;
  };
  if (opts.creators !== null) add(opts.creatorsName ?? "Creators", opts.creators ?? { headers: CREATOR_HEADERS, rows: [] }, [5, 6]);
  if (opts.invitations !== null) add(opts.invitationsName ?? "Invitations", opts.invitations ?? { headers: INVITE_HEADERS, rows: [] });
  if (opts.notes) {
    const ws = wb.addWorksheet("Read me");
    [
      "Glowleaf creator roster. Fill the Creators and Invitations sheets, then upload on the dashboard.",
      "Creators: one row per creator. Fees are whole rupees (e.g. 12000). Max Approved Fee must be at least the Standard Fee.",
      "Invitations: one row per creator invited to this campaign. 'Creator' is the Creator ID from the Creators sheet.",
      "Every invitation needs a Brand Manager Email: that person receives escalations and the final summary.",
      "If anything in the file is incomplete or inconsistent, nothing is sent and the dashboard tells you exactly what to fix.",
    ].forEach((t) => ws.addRow([t]));
    ws.getColumn(1).width = 120;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const TEMPLATE_CREATORS: SheetData = {
  headers: CREATOR_HEADERS,
  rows: [
    ["C-001", "Aanya Kapoor", "aanya@example.com", "skincare", 12000, 15000],
    ["C-002", "Rohan Mehta", "rohan@example.com", "men's grooming", 9000, 11000],
  ],
};
export const TEMPLATE_INVITES: SheetData = {
  headers: INVITE_HEADERS,
  rows: [
    ["INV-001", "C-001", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-20", "manager@glowleaf.example"],
    ["INV-002", "C-002", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-20", "manager@glowleaf.example"],
  ],
};
