import { json, UUID_RE } from "@/lib/http";
import { getInvitationDetail } from "@/lib/orchestrate/views";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  const d = await getInvitationDetail(id);
  return d ? json(d) : json({ error: "not found" }, 404);
}
