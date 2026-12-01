// The Google refresh token is a long-lived credential, so it is stored encrypted (AES-256-GCM) with a key
// derived from APP_SECRET. The same secret signs the OAuth "state" so a forged callback is rejected.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cfg } from "../config.ts";

export function appSecret(): string {
  const s = cfg().appSecret;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET is not set. Add a long random value to your environment variables.");
  return "glowleaf-local-dev-secret-change-me"; // local development only
}

const key = () => createHash("sha256").update(`glowleaf:token:${appSecret()}`).digest();

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}

export function decrypt(blob: string): string {
  const [v, iv, tag, data] = blob.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("bad token blob");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

const sig = (data: string) => createHmac("sha256", createHash("sha256").update(`glowleaf:state:${appSecret()}`).digest()).update(data).digest("base64url");

/** state = nonce.timestamp.signature ; the nonce is also set in a cookie, so both must match. */
export function newState(): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString("base64url");
  const body = `${nonce}.${Date.now()}`;
  return { state: `${body}.${sig(body)}`, nonce };
}

export function checkState(state: string | null, cookieNonce: string | null, maxAgeMs = 10 * 60 * 1000): boolean {
  if (!state || !cookieNonce) return false;
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  const [nonce, ts, mac] = parts;
  const expect = sig(`${nonce}.${ts}`);
  const a = Buffer.from(mac);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  if (nonce !== cookieNonce) return false;
  const age = Date.now() - Number(ts);
  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
}
