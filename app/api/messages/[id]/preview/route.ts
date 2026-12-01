import { json, UUID_RE } from "@/lib/http";
import { query } from "@/lib/db";
import { LOGO_CID, TEST_NOTE_MARKER } from "@/lib/mail/html";
import { LEAF_PNG_BASE64 } from "@/lib/mail/logo-png";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The designed email exactly as the creator sees it (inline logo swapped for a data URI so it renders in the dashboard).
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: "not found" }, 404);
  const r = await query(`SELECT body_html FROM messages WHERE id=$1 AND direction='out'`, [id]);
  const html: string | null = r.rows[0]?.body_html ?? null;
  if (!html) return json({ error: "no designed email for this message" }, 404);
  return new Response(html.replace(`cid:${LOGO_CID}`, `data:image/png;base64,${LEAF_PNG_BASE64}`).replace(TEST_NOTE_MARKER, ""), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}
