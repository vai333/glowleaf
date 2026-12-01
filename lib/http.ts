import { NextResponse } from "next/server";
import { cfg } from "./config.ts";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard calls send x-ui; external pingers must send the bearer secret. */
export function tickAllowed(req: Request): boolean {
  const auth = req.headers.get("authorization") || "";
  const secret = cfg().cronSecret;
  if (secret && auth === `Bearer ${secret}`) return true;
  if (req.headers.get("x-ui") === "1") return true;
  return false;
}
