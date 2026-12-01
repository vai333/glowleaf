import { NextResponse } from "next/server";
import { cfg } from "@/lib/config";
import { newState } from "@/lib/google/crypto";
import { buildAuthUrl, googleConfigured } from "@/lib/google/oauth";
import { ensureSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Start "Connect Google": send the browser to Google's consent screen.
export async function GET(req: Request) {
  await ensureSettings();
  const back = (reason: string) => NextResponse.redirect(new URL(`/settings?google=error&reason=${encodeURIComponent(reason)}`, cfg().appBaseUrl));
  if (!googleConfigured()) return back("Add the Google client ID and secret in Settings first.");
  try {
    const { state, nonce } = newState();
    const res = NextResponse.redirect(buildAuthUrl(state, new URL(req.url).searchParams.get("hint") ?? undefined));
    res.cookies.set("gl_oauth", nonce, { httpOnly: true, sameSite: "lax", secure: cfg().appBaseUrl.startsWith("https"), maxAge: 600, path: "/api/google" });
    return res;
  } catch (e) {
    return back(String((e as Error).message));
  }
}
