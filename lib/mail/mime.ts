// Builds a standards-compliant email (RFC 5322 / MIME) for the Gmail API:
//   multipart/mixed
//     multipart/alternative
//        text/plain
//        multipart/related   (HTML + the inline logo, referenced as cid:)
//     application/pdf       (the agreement)
// Every header value is checked for line breaks (header injection), non-ASCII names/subjects use RFC 2047.

import { randomBytes } from "node:crypto";

export type MimePart = { filename: string; contentType: string; base64: string; cid?: string };
export type MimeInput = {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  replyTo?: string | null;
  messageId: string; // without <>
  inReplyTo?: string | null; // without <>
  references?: string[];
  inline?: MimePart[]; // images referenced from the HTML by cid
  attachments?: MimePart[];
  headers?: Record<string, string>;
  date?: Date;
};

const CRLF = "\r\n";
const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);

function safeHeader(name: string, value: string, allowFold = false): string {
  // A legitimate folded header continues on the next line after CRLF + a space (used for long encoded words).
  const v = allowFold ? value.replace(/\r\n[ \t]/g, " ") : value;
  if (/[\r\n\0]/.test(v)) throw new Error(`Invalid characters in the ${name} header`);
  return value;
}

/** RFC 2047 "encoded words" for non-ASCII text, in chunks that never split a character. */
export function encodeWords(s: string): string {
  if (ascii(s)) return s;
  const words: string[] = [];
  let cur = "";
  for (const ch of s) {
    if (Buffer.byteLength(cur + ch, "utf8") > 42) {
      words.push(cur);
      cur = "";
    }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join(`${CRLF} `);
}

function fold(name: string, value: string): string {
  const line = `${name}: ${value}`;
  if (line.length <= 76 || value.includes(CRLF)) return line;
  const out: string[] = [];
  let cur = `${name}:`;
  for (const w of value.split(" ")) {
    if (cur.length + 1 + w.length > 76 && cur.trim() !== `${name}:`) {
      out.push(cur);
      cur = ` ${w}`;
    } else cur += (cur.endsWith(":") ? " " : " ") + w;
  }
  out.push(cur);
  return out.join(CRLF);
}

const wrap64 = (b64: string) => b64.replace(/(.{76})/g, `$1${CRLF}`).replace(/\r\n$/, "");
const b64 = (s: string | Buffer) => wrap64(Buffer.from(s as any, typeof s === "string" ? "utf8" : undefined).toString("base64"));
const boundary = () => `=_glowleaf_${randomBytes(12).toString("hex")}`;
const quoteName = (n: string) => (ascii(n) ? `"${n.replace(/(["\\])/g, "\\$1")}"` : encodeWords(n));

function textPart(text: string): string {
  return ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(text.replace(/\r?\n/g, CRLF))].join(CRLF);
}
function htmlPart(html: string): string {
  return ["Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(html)].join(CRLF);
}
function filePart(p: MimePart, disposition: "inline" | "attachment"): string {
  const name = encodeWords(safeHeader("filename", p.filename)).replace(/"/g, "");
  const lines = [
    `Content-Type: ${safeHeader("content-type", p.contentType)}; name="${name}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: ${disposition}; filename="${name}"`,
  ];
  if (p.cid) lines.push(`Content-ID: <${safeHeader("content-id", p.cid)}>`);
  return [...lines, "", wrap64(p.base64.replace(/\s+/g, ""))].join(CRLF);
}

export function buildMime(m: MimeInput): string {
  const head: string[] = [];
  const add = (k: string, v: string) => head.push(fold(k, safeHeader(k, v, true)));
  add("From", `${quoteName(m.fromName)} <${safeHeader("from", m.fromEmail)}>`);
  add("To", safeHeader("to", m.to));
  add("Subject", encodeWords(safeHeader("subject", m.subject)));
  add("Date", (m.date ?? new Date()).toUTCString().replace("GMT", "+0000"));
  add("Message-ID", `<${safeHeader("message-id", m.messageId)}>`);
  if (m.replyTo) add("Reply-To", safeHeader("reply-to", m.replyTo));
  if (m.inReplyTo) add("In-Reply-To", `<${safeHeader("in-reply-to", m.inReplyTo)}>`);
  if (m.references?.length) add("References", m.references.map((r) => `<${safeHeader("references", r)}>`).join(" "));
  for (const [k, v] of Object.entries(m.headers ?? {})) add(k, v);
  add("MIME-Version", "1.0");

  // the readable body: plain text, optionally with an HTML twin (+ inline images)
  let body: { type: string; content: string };
  if (m.html) {
    const alt = boundary();
    let htmlBlock = htmlPart(m.html);
    if (m.inline?.length) {
      const rel = boundary();
      htmlBlock = [`Content-Type: multipart/related; boundary="${rel}"`, "", `--${rel}`, htmlBlock, ...m.inline.flatMap((p) => [`--${rel}`, filePart(p, "inline")]), `--${rel}--`].join(CRLF);
    }
    body = {
      type: `multipart/alternative; boundary="${alt}"`,
      content: [`--${alt}`, textPart(m.text), `--${alt}`, htmlBlock, `--${alt}--`].join(CRLF),
    };
  } else {
    body = { type: "text/plain; charset=UTF-8", content: "" };
  }

  if (m.attachments?.length) {
    const mix = boundary();
    const first = m.html ? [`Content-Type: ${body.type}`, "", body.content].join(CRLF) : textPart(m.text);
    return [...head, `Content-Type: multipart/mixed; boundary="${mix}"`, "", `--${mix}`, first, ...m.attachments.flatMap((p) => [`--${mix}`, filePart(p, "attachment")]), `--${mix}--`, ""].join(CRLF);
  }
  if (m.html) return [...head, `Content-Type: ${body.type}`, "", body.content, ""].join(CRLF);
  return [...head, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(m.text.replace(/\r?\n/g, CRLF)), ""].join(CRLF);
}

export const toBase64Url = (raw: string) => Buffer.from(raw, "utf8").toString("base64url");
