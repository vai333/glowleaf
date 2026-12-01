// Sign in with Google (OAuth 2.0, authorization-code flow) so GlowLeaf can send and read email as the
// manager's own Gmail account. Scopes are the minimum needed: send, and read (to see creators' replies).

import { cfg } from "../config.ts";
import { kvGet, kvSet, query } from "../db.ts";
import { decrypt, encrypt } from "./crypto.ts";

export const SCOPE_SEND = "https://www.googleapis.com/auth/gmail.send";
export const SCOPE_READ = "https://www.googleapis.com/auth/gmail.readonly";
export const SCOPES = ["openid", "email", SCOPE_SEND, SCOPE_READ];

export const googleConfigured = () => !!(cfg().google.clientId && cfg().google.clientSecret);

export function buildAuthUrl(state: string, loginHint?: string): string {
  const g = cfg().google;
  const u = new URL(g.authUrl);
  u.searchParams.set("client_id", g.clientId);
  u.searchParams.set("redirect_uri", g.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPES.join(" "));
  u.searchParams.set("access_type", "offline"); // gives us a refresh token
  u.searchParams.set("prompt", "consent"); // always return a refresh token, even on reconnect
  u.searchParams.set("state", state);
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; scope?: string; error?: string; error_description?: string };

async function tokenCall(form: Record<string, string>): Promise<{ ok: boolean; status: number; json: TokenResponse }> {
  const res = await fetch(cfg().google.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  return { ok: res.ok, status: res.status, json };
}

export function plainTokenError(e?: string): string {
  switch (e) {
    case "invalid_grant":
      return "Google sign-in expired or was revoked. Please connect Google again in Settings.";
    case "invalid_client":
    case "unauthorized_client":
      return "The Google client ID or secret in Settings isn't right. Check them against Google Cloud, then connect again.";
    case "redirect_uri_mismatch":
      return "The redirect address isn't registered in Google Cloud. Add the address shown in Settings to your OAuth client.";
    case "access_denied":
      return "Google sign-in was cancelled.";
    default:
      return "Google refused the sign-in. Please try connecting again.";
  }
}

export async function exchangeCode(code: string): Promise<{ refreshToken: string; email: string; scopes: string[] }> {
  const g = cfg().google;
  const r = await tokenCall({ code, client_id: g.clientId, client_secret: g.clientSecret, redirect_uri: g.redirectUri, grant_type: "authorization_code" });
  if (!r.ok || !r.json.access_token) throw new Error(plainTokenError(r.json.error));
  if (!r.json.refresh_token) throw new Error("Google didn't give GlowLeaf long-term access. Remove GlowLeaf at myaccount.google.com/permissions, then connect again.");
  const scopes = String(r.json.scope ?? "").split(/\s+/).filter(Boolean);
  if (!scopes.includes(SCOPE_SEND) || !scopes.includes(SCOPE_READ)) {
    throw new Error("GlowLeaf needs both permissions (send email, and read replies). Connect again and keep both ticked.");
  }
  let email = "";
  try {
    const payload = JSON.parse(Buffer.from(String(r.json.id_token).split(".")[1], "base64url").toString("utf8"));
    email = String(payload.email ?? "").toLowerCase();
  } catch {
    // fall through
  }
  if (!email) throw new Error("Google didn't tell us which account this is. Please try again.");
  return { refreshToken: r.json.refresh_token, email, scopes };
}

/* ---------------------------------------------------------------- stored connection */

type Stored = { email: string; rt: string; scopes: string[]; connectedAt: string; problem: string | null };
export type Connection = { email: string; refreshToken: string; scopes: string[]; connectedAt: string; problem: string | null };

async function readStored(): Promise<Stored | null> {
  const raw = await kvGet("google");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
}

/** Just the connected account's address (no secrets), for building reply addresses. */
export async function peekAccountEmail(): Promise<string | null> {
  const s = await readStored();
  return s && !s.problem ? s.email : null;
}

export async function saveConnection(email: string, refreshToken: string, scopes: string[]): Promise<void> {
  await kvSet("google", JSON.stringify({ email, rt: encrypt(refreshToken), scopes, connectedAt: new Date().toISOString(), problem: null } satisfies Stored));
  clearAccessCache();
  await query(`DELETE FROM kv WHERE key='gmail_after'`); // start reading replies from "now" for the new account
  // Emails that were waiting for Google to be connected go out straight away.
  await query(`UPDATE messages SET next_attempt_at = now() WHERE direction='out' AND send_state='queued'`);
  await query(`UPDATE summary_sends SET next_attempt_at = now() WHERE send_state='queued'`);
}

export async function loadConnection(): Promise<Connection | null> {
  const s = await readStored();
  if (!s) return null;
  try {
    return { email: s.email, refreshToken: decrypt(s.rt), scopes: s.scopes, connectedAt: s.connectedAt, problem: s.problem };
  } catch {
    return { email: s.email, refreshToken: "", scopes: s.scopes, connectedAt: s.connectedAt, problem: "GlowLeaf couldn't read the saved Google sign-in (the app secret changed). Please connect Google again." };
  }
}

export async function setProblem(text: string | null): Promise<void> {
  const s = await readStored();
  if (!s || s.problem === text) return;
  await kvSet("google", JSON.stringify({ ...s, problem: text }));
}

export async function disconnect(): Promise<void> {
  const c = await loadConnection();
  clearAccessCache();
  await query(`DELETE FROM kv WHERE key IN ('google','gmail_after')`);
  if (c?.refreshToken) {
    try {
      await fetch(`${cfg().google.revokeUrl}?token=${encodeURIComponent(c.refreshToken)}`, { method: "POST", signal: AbortSignal.timeout(8_000) });
    } catch {
      // best effort: the connection is already gone on our side
    }
  }
}

/* ---------------------------------------------------------------- access tokens */

type G = typeof globalThis & { __glAccess?: { token: string; exp: number; rt: string } };
const clearAccessCache = () => {
  (globalThis as G).__glAccess = undefined;
};
export const dropAccessToken = clearAccessCache;

export type AccessResult = { ok: true; token: string; email: string } | { ok: false; error: string; fatal: boolean };

export async function getAccessToken(): Promise<AccessResult> {
  const conn = await loadConnection();
  if (!conn) return { ok: false, error: "Google isn't connected. Connect it in Settings to send and receive email.", fatal: false };
  if (conn.problem || !conn.refreshToken) return { ok: false, error: conn.problem ?? "Google needs to be reconnected in Settings.", fatal: true };
  const cached = (globalThis as G).__glAccess;
  if (cached && cached.rt === conn.refreshToken && cached.exp > Date.now() + 60_000) return { ok: true, token: cached.token, email: conn.email };
  if (!googleConfigured()) return { ok: false, error: "The Google client ID and secret are missing in Settings.", fatal: true };
  const g = cfg().google;
  try {
    const r = await tokenCall({ client_id: g.clientId, client_secret: g.clientSecret, refresh_token: conn.refreshToken, grant_type: "refresh_token" });
    if (!r.ok || !r.json.access_token) {
      const fatal = r.status === 400 || r.status === 401;
      const msg = plainTokenError(r.json.error);
      if (fatal) await setProblem(msg);
      return { ok: false, error: msg, fatal };
    }
    (globalThis as G).__glAccess = { token: r.json.access_token, exp: Date.now() + (r.json.expires_in ?? 3600) * 1000, rt: conn.refreshToken };
    if (conn.problem) await setProblem(null);
    return { ok: true, token: r.json.access_token, email: conn.email };
  } catch {
    return { ok: false, error: "Couldn't reach Google just now. GlowLeaf will try again.", fatal: false };
  }
}

export async function googleStatus() {
  const c = await loadConnection();
  return {
    configured: googleConfigured(),
    connected: !!c && !c.problem,
    email: c?.email ?? null,
    connectedAt: c?.connectedAt ?? null,
    problem: c?.problem ?? null,
    redirectUri: cfg().google.redirectUri,
  };
}
