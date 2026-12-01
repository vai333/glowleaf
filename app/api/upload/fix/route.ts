import { after } from "next/server";
import { json } from "@/lib/http";
import { draftToWorkbook, type DraftRow } from "@/lib/excel/draft";
import { explainAll } from "@/lib/excel/explain";
import { kick } from "@/lib/orchestrate/engine";
import { intake } from "@/lib/orchestrate/intake";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// "Fix it on the website": the manager edits the cells in the browser and sends them back.
// They go through exactly the same validation as an uploaded file.
function cleanRows(v: unknown): DraftRow[] | null {
  if (!v || typeof v !== "object" || !Array.isArray((v as any).rows)) return null;
  const rows = (v as any).rows as unknown[];
  if (rows.length > 500) return null;
  const out: DraftRow[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object" || !Array.isArray((r as any).cells)) return null;
    const cells = ((r as any).cells as unknown[]).slice(0, 12).map((c) => String(c ?? "").slice(0, 400));
    const row = Number.isInteger((r as any).row) && (r as any).row >= 2 && (r as any).row <= 100000 ? ((r as any).row as number) : null;
    out.push({ row, cells });
  }
  return out;
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const creators = cleanRows(b?.creators);
  const invitations = cleanRows(b?.invitations);
  if (!creators || !invitations) {
    return json({ ok: false, errors: explainAll([{ code: "E03", sheet: null, row: null, field: null, message: "The edited list couldn't be read. Nothing was sent." }]) }, 400);
  }
  const buf = await draftToWorkbook({ creators: { rows: creators }, invitations: { rows: invitations } });
  const label = typeof b?.label === "string" && b.label.trim() ? `${b.label.trim().slice(0, 80)} (fixed on the website)` : "Roster fixed on the website";
  const r = await intake(buf, { displayName: label, recordRejected: false });
  if (r.runId) after(async () => void (await kick()));
  return json(r.body, r.status);
}
