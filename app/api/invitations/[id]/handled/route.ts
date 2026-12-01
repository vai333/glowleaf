import { json, UUID_RE } from "@/lib/http";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Display-only flag: the manager handled this escalation by hand. Status stays ESCALATED.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  const r = await query(`UPDATE invitations SET handled=true WHERE id=$1 AND escalation_reason IS NOT NULL`, [id]);
  return r.rowCount ? json({ ok: true }) : json({ error: "nothing to mark" }, 404);
}
