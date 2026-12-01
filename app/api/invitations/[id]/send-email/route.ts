import { after } from "next/server";
import { json, UUID_RE } from "@/lib/http";
import { flushOutbox } from "@/lib/mail/send";
import { sendForManager } from "@/lib/orchestrate/manager-mail";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Send the manager's own (or AI-assisted, human-reviewed) email to the creator.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ ok: false, error: "not found" }, 404);
  const b = await req.json().catch(() => null);
  const r = await sendForManager(id, b?.subject, b?.body, b?.confirmAboveCap === true);
  if (r.queued) after(async () => void (await flushOutbox().catch(() => null)));
  return json(r.body, r.status);
}
