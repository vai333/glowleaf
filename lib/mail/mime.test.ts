import { test } from "node:test";
import assert from "node:assert/strict";
import { simpleParser } from "mailparser";
import { buildMime, encodeWords, toBase64Url } from "./mime.ts";

const base = { fromName: "GlowLeaf", fromEmail: "manager@gmail.com", to: "riya@example.com", subject: "[INV-001] GlowLeaf x Glow Serum: collab invite", text: "Hi Riya,\n\nPlain text body.\n", messageId: "glowleaf.abc@gmail.com" };
const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const pdf = Buffer.from("%PDF-1.7 fake pdf bytes").toString("base64");

test("a full email (text + html + inline logo + PDF) parses back exactly", async () => {
  const raw = buildMime({
    ...base,
    html: "<html><body><img src=\"cid:glowleaf-logo\"><p>Hello ₹12,000</p></body></html>",
    replyTo: "manager+inv-001.abc123defg@gmail.com",
    inReplyTo: "prev@gmail.com",
    references: ["prev@gmail.com"],
    inline: [{ filename: "glowleaf-logo.png", contentType: "image/png", base64: png, cid: "glowleaf-logo" }],
    attachments: [{ filename: "GlowLeaf-Agreement-INV-001.pdf", contentType: "application/pdf", base64: pdf }],
    headers: { "X-GlowLeaf-Message": "m1" },
  });
  const m = await simpleParser(raw);
  assert.equal(m.subject, base.subject);
  assert.equal(m.from?.value[0].address, "manager@gmail.com");
  assert.equal(m.from?.value[0].name, "GlowLeaf");
  assert.equal((m.to as any).value[0].address, "riya@example.com");
  assert.equal((m.replyTo as any).value[0].address, "manager+inv-001.abc123defg@gmail.com");
  assert.equal(m.messageId, "<glowleaf.abc@gmail.com>");
  assert.equal(m.inReplyTo, "<prev@gmail.com>");
  assert.match(String(m.text), /Plain text body/);
  assert.match(String(m.html), /₹12,000/);
  const pdfAtt = m.attachments.find((a) => a.contentType === "application/pdf")!;
  assert.equal(pdfAtt.filename, "GlowLeaf-Agreement-INV-001.pdf");
  assert.equal(pdfAtt.content.toString(), "%PDF-1.7 fake pdf bytes");
  const img = m.attachments.find((a) => a.contentType === "image/png")!;
  assert.equal(img.cid, "glowleaf-logo");
  assert.equal(img.contentDisposition, "inline");
  assert.equal(m.headers.get("x-glowleaf-message"), "m1");
});

test("text-only and html-without-attachments shapes also parse", async () => {
  const a = await simpleParser(buildMime({ ...base }));
  assert.match(String(a.text), /Plain text body/);
  assert.equal(a.attachments.length, 0);
  const b = await simpleParser(buildMime({ ...base, html: "<p>hi</p>" }));
  assert.match(String(b.html), /<p>hi<\/p>/);
  assert.match(String(b.text), /Plain text body/);
});

test("non-ASCII names and subjects are RFC 2047 encoded and survive", async () => {
  const m = await simpleParser(buildMime({ ...base, fromName: "ग्लोलीफ GlowLeaf", subject: "[INV-001] Offer ₹12,000 für Ananya – déjà vu" }));
  assert.equal(m.subject, "[INV-001] Offer ₹12,000 für Ananya – déjà vu");
  assert.equal(m.from?.value[0].name, "ग्लोलीफ GlowLeaf");
  assert.ok(!/[^\x00-\x7f]/.test(buildMime({ ...base, subject: "Offer ₹12,000" }).split("\r\n\r\n")[0]), "headers must be pure ASCII");
  assert.match(encodeWords("plain ascii"), /^plain ascii$/);
});

test("header injection is impossible: line breaks in any header are refused", () => {
  assert.throws(() => buildMime({ ...base, subject: "Hi\r\nBcc: attacker@evil.com" }));
  assert.throws(() => buildMime({ ...base, to: "a@b.com\r\nBcc: x@y.com" }));
  assert.throws(() => buildMime({ ...base, replyTo: "a@b.com\nX: y" }));
  assert.throws(() => buildMime({ ...base, headers: { "X-Test": "v\r\nBcc: z@z.com" } }));
});

test("long subjects fold and the base64url wrapper is URL-safe", async () => {
  const subject = "[INV-001] " + "very long subject words ".repeat(8).trim();
  const raw = buildMime({ ...base, subject });
  assert.ok(raw.split("\r\n").slice(0, 12).every((l) => l.length <= 78));
  assert.equal((await simpleParser(raw)).subject, subject);
  assert.ok(!/[+/=]/.test(toBase64Url(raw)));
});
