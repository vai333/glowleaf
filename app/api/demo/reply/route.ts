import { randomUUID } from "node:crypto";
import { json, UUID_RE } from "@/lib/http";
import { query } from "@/lib/db";
import { flushOutbox } from "@/lib/mail/send";
import { ingestInbound, processInbound } from "@/lib/orchestrate/engine";
import { ensureSettings } from "@/lib/settings";
import { replyToFor } from "@/lib/mail/send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Simulates a creator replying. It goes through the SAME pipeline as a real inbound email.
export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || !UUID_RE.test(b.invitationId ?? "") || typeof b.text !== "string" || !b.text.trim()) {
    return json({ error: "invitationId and text are required" }, 400);
  }
  const inv = (
    await query(
      `SELECT i.invite_code, i.token, i.product, lower(cr.email) AS email FROM invitations i JOIN creators cr ON cr.id=i.creator_id WHERE i.id=$1`,
      [b.invitationId],
    )
  ).rows[0];
  if (!inv) return json({ error: "invitation not found" }, 404);
  await ensureSettings();
  const r = await ingestInbound({
    providerId: `sim-${randomUUID()}`,
    fromEmail: String(b.fromEmail || inv.email),
    toAddrs: [replyToFor(inv.invite_code, inv.token) ?? `demo+${String(inv.invite_code).toLowerCase()}.${inv.token}@glowleaf.invalid`],
    subject: `Re: [${inv.invite_code}] Glowleaf x ${inv.product}`,
    text: String(b.text).slice(0, 5000),
  });
  if (r.id) {
    await processInbound(r.id);
    await flushOutbox();
  }
  return json({ ok: true, messageId: r.id });
}
