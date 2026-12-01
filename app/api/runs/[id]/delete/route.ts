import { json, UUID_RE } from "@/lib/http";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  await query(`DELETE FROM runs WHERE id=$1`, [id]); // cascades to creators, invitations, messages
  return json({ ok: true });
}
