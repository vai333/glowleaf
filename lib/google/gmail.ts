// A small Gmail API client (users.messages.send / list / get) plus a parser that turns a Gmail
// message into the shape the rest of GlowLeaf already understands.

import { cfg } from "../config.ts";
import { bareEmail } from "../domain/text.ts";
import { dropAccessToken, getAccessToken } from "./oauth.ts";

export type GmailResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; reason?: string };

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, retry = true): Promise<GmailResult<T>> {
  const t = await getAccessToken();
  if (!t.ok) return { ok: false, status: t.fatal ? 401 : 503, error: t.error, reason: t.fatal ? "auth" : "not_connected" };
  try {
    const res = await fetch(`${cfg().google.apiBase}/gmail/v1/users/me${path}`, {
      method,
      headers: { Authorization: `Bearer ${t.token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });
    if (res.status === 401 && retry) {
      dropAccessToken();
      return call<T>(method, path, body, false);
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = String(json?.error?.errors?.[0]?.reason ?? json?.error?.status ?? "");
      return { ok: false, status: res.status, error: String(json?.error?.message ?? `HTTP ${res.status}`), reason };
    }
    return { ok: true, data: json as T };
  } catch (e) {
    return { ok: false, status: 0, error: String((e as Error).message), reason: "network" };
  }
}

export const sendRaw = (rawBase64Url: string) => call<{ id: string; threadId: string }>("POST", "/messages/send", { raw: rawBase64Url });
export const getMessage = (id: string, format: "full" | "metadata" = "full") =>
  call<GmailMessage>("GET", `/messages/${encodeURIComponent(id)}?format=${format}${format === "metadata" ? "&metadataHeaders=Message-ID&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To" : ""}`);
export const listMessages = (q: string, pageToken?: string) =>
  call<{ messages?: Array<{ id: string; threadId: string }>; nextPageToken?: string }>("GET", `/messages?q=${encodeURIComponent(q)}&maxResults=50${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
export const getProfile = () => call<{ emailAddress: string }>("GET", "/profile");

/** Find one of OUR sent messages again (used to avoid sending twice after a crash). */
export async function findSentByRfcId(rfcId: string): Promise<{ id: string; threadId: string } | null> {
  const r = await listMessages(`in:sent rfc822msgid:${rfcId}`);
  return r.ok && r.data.messages?.[0] ? r.data.messages[0] : null;
}
export async function findSentBySubject(to: string, subject: string): Promise<{ id: string; threadId: string } | null> {
  const r = await listMessages(`in:sent to:${to} subject:"${subject.replace(/"/g, "")}" newer_than:2d`);
  return r.ok && r.data.messages?.[0] ? r.data.messages[0] : null;
}

/* ---------------------------------------------------------------- parsing */

export type GmailPart = { mimeType?: string; headers?: Array<{ name: string; value: string }>; body?: { data?: string; size?: number; attachmentId?: string }; parts?: GmailPart[]; filename?: string };
export type GmailMessage = { id: string; threadId: string; internalDate?: string; labelIds?: string[]; snippet?: string; payload?: GmailPart };

export type ParsedMail = {
  id: string;
  threadId: string;
  internalDate: number;
  labelIds: string[];
  from: string;
  to: string[]; // every address the message was addressed to (To, Cc, Delivered-To, X-Original-To)
  subject: string;
  text: string;
  html: string;
  messageId: string;
  inReplyTo: string;
  references: string[];
  headers: Record<string, string>;
};

const dec = (data: string, charset?: string): string => {
  const buf = Buffer.from(data, "base64url");
  try {
    return new TextDecoder(charset || "utf-8", { fatal: false }).decode(buf);
  } catch {
    return buf.toString("utf8");
  }
};
const charsetOf = (p: GmailPart) => /charset="?([\w-]+)"?/i.exec(p.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "")?.[1];
const stripBrackets = (s: string) => s.replace(/[<>\s]/g, "");
const addrs = (v: string) => (v.match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? []).map((a) => a.toLowerCase());

export function parseGmailMessage(m: GmailMessage): ParsedMail {
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  let text = "";
  let html = "";
  const walk = (p: GmailPart) => {
    if (p.filename) return; // attachments are ignored (metadata only)
    if (p.mimeType === "text/plain" && p.body?.data && !text) text = dec(p.body.data, charsetOf(p));
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = dec(p.body.data, charsetOf(p));
    for (const c of p.parts ?? []) walk(c);
  };
  if (m.payload) walk(m.payload);
  const to = [...new Set([headers["to"], headers["cc"], headers["delivered-to"], headers["x-original-to"]].filter(Boolean).flatMap((v) => addrs(v)))];
  return {
    id: m.id,
    threadId: m.threadId,
    internalDate: Number(m.internalDate ?? 0),
    labelIds: m.labelIds ?? [],
    from: bareEmail(headers["from"] ?? ""),
    to,
    subject: headers["subject"] ?? "",
    text,
    html,
    messageId: stripBrackets(headers["message-id"] ?? ""),
    inReplyTo: stripBrackets(headers["in-reply-to"] ?? ""),
    references: (headers["references"] ?? "").split(/\s+/).map(stripBrackets).filter(Boolean),
    headers,
  };
}
