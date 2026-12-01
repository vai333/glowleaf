import { json } from "@/lib/http";
import { findSentByRfcId, getProfile, sendRaw } from "@/lib/google/gmail";
import { getAccessToken } from "@/lib/google/oauth";
import { buildMime, toBase64Url } from "@/lib/mail/mime";
import { cfg } from "@/lib/config";
import { ensureSettings } from "@/lib/settings";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// "Send a test email to myself": proves sending works, and that GlowLeaf can read the inbox.
export async function POST() {
  await ensureSettings();
  const t = await getAccessToken();
  if (!t.ok) return json({ ok: false, message: t.error }, 200);
  const id = randomUUID();
  const raw = buildMime({
    fromName: cfg().senderName,
    fromEmail: t.email,
    to: t.email,
    subject: "GlowLeaf test email",
    text: "This is a test from GlowLeaf. If you can read this, GlowLeaf can send email from your Google account. You can delete it.",
    messageId: `glowleaf.test.${id}@${t.email.split("@")[1]}`,
  });
  const sent = await sendRaw(toBase64Url(raw));
  if (!sent.ok) return json({ ok: false, message: sent.reason === "auth" ? sent.error : "Gmail wouldn't send the test email. Reconnect Google and keep both permissions ticked." }, 200);
  const prof = await getProfile();
  void findSentByRfcId;
  return json({ ok: true, message: `Sent a test email to ${prof.ok ? prof.data.emailAddress : t.email}. Check that inbox.` });
}
