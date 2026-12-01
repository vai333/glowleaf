import { json, UUID_RE } from "@/lib/http";
import { buildFounderReport } from "@/lib/report/founder";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// The founder summary workbook for a run (a snapshot, so it also works while the run is still going).
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  try {
    const r = await buildFounderReport(id);
    if (!r) return json({ error: "No report for this run" }, 404);
    return new Response(new Uint8Array(r.buffer), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${r.fileName}"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return json({ error: String((e as Error).message) }, 500);
  }
}
