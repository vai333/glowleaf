import { json } from "@/lib/http";
import { disconnect } from "@/lib/google/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  try {
    await disconnect();
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message) }, 500);
  }
}
