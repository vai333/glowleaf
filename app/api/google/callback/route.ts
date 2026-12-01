import { NextResponse } from "next/server";
import { cfg } from "@/lib/config";
import { checkState } from "@/lib/google/crypto";
import { exchangeCode, plainTokenError, saveConnection } from "@/lib/google/oauth";
import { ensureSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Google sends the browser back here with ?code=... (or ?error=...). We verify the signed state, swap the
// code for a long-lived refresh token, store it encrypted, and return to Settings.
export async function GET(req: Request) {
  await ensureSettings();
  const url = new URL(req.url);
  const done = (qs: string) => {
    const res = NextResponse.redirect(new URL(`/settings?${qs}`, cfg().appBaseUrl));
    res.cookies.set("gl_oauth", "", { maxAge: 0, path: "/api/google" });
    return res;
  };
  const fail = (reason: string) => done(`google=error&reason=${encodeURIComponent(reason)}`);
  const err = url.searchParams.get("error");
  if (err) return fail(plainTokenError(err));
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)gl_oauth=([^;]+)/)?.[1] ?? null;
  if (!checkState(url.searchParams.get("state"), cookie)) return fail("That sign-in link expired or didn't start here. Please press Connect Google again.");
  const code = url.searchParams.get("code");
  if (!code) return fail("Google didn't send a sign-in code. Please try again.");
  try {
    const c = await exchangeCode(code);
    await saveConnection(c.email, c.refreshToken, c.scopes);
    return done("google=connected");
  } catch (e) {
    return fail(String((e as Error).message));
  }
}
