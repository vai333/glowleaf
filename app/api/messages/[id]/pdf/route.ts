import { json, UUID_RE } from "@/lib/http";
import { query } from "@/lib/db";
import { buildContractPdf } from "@/lib/pdf/contract";
import { contractForMessage } from "@/lib/pdf/for-message";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The PDF agreement that went out with this email, regenerated identically from what was stored.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  const r = await query(`SELECT invitation_id, fee, attach_pdf, attach_terms, created_at FROM messages WHERE id=$1 AND direction='out' AND attach_pdf IS NOT NULL`, [id]);
  if (!r.rows[0]) return json({ error: "no agreement for this message" }, 404);
  try {
    const data = await contractForMessage(r.rows[0]);
    const pdf = await buildContractPdf(data);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `inline; filename="GlowLeaf-Agreement-${data.inviteCode}${data.kind === "CONFIRMED" ? "-confirmed" : ""}.pdf"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return json({ error: String((e as Error).message) }, 500);
  }
}
