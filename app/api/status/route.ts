import { json } from "@/lib/http";
import { getStatus } from "@/lib/orchestrate/views";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    return json(await getStatus());
  } catch (e) {
    return json({ error: String((e as Error).message) }, 500);
  }
}
