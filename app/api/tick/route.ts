import { json, tickAllowed } from "@/lib/http";
import { tick } from "@/lib/orchestrate/engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(req: Request) {
  if (!tickAllowed(req)) return json({ error: "unauthorized" }, 401);
  try {
    return json({ ok: true, processed: await tick() });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message) }, 500);
  }
}
export const POST = handle;
export const GET = handle; // some pingers can only GET
