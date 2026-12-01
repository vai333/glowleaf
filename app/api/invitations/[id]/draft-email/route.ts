import { json, UUID_RE } from "@/lib/http";
import { draftForManager } from "@/lib/orchestrate/manager-mail";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// "Write it with AI": returns a first draft for the manager to review and edit. Sends nothing.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ ok: false, error: "not found" }, 404);
  const b = await req.json().catch(() => null);
  const r = await draftForManager(id, b?.stance, b?.notes);
  return json(r.body, r.status);
}
