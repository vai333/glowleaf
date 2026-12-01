import { json, UUID_RE } from "@/lib/http";
import { attachInbound } from "@/lib/orchestrate/engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || !UUID_RE.test(b.inboundId ?? "") || !UUID_RE.test(b.invitationId ?? "")) return json({ error: "inboundId and invitationId are required" }, 400);
  try {
    await attachInbound(b.inboundId, b.invitationId);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String((e as Error).message) }, 400);
  }
}
