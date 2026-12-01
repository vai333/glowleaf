import { json } from "@/lib/http";
import { getSettingsView, updateSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    return json(await getSettingsView());
  } catch (e) {
    return json({ error: String((e as Error).message) }, 500);
  }
}

// Partial update. Secrets are write-only: they are never returned, only whether one is set.
export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send a JSON object of settings." }, 400);
  try {
    const r = await updateSettings(body as Record<string, unknown>);
    if (!r.ok) return json({ ok: false, errors: r.errors }, 422);
    return json({ ok: true, ...(await getSettingsView()) });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message) }, 500);
  }
}
