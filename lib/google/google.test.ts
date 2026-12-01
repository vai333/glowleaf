import { test } from "node:test";
import assert from "node:assert/strict";
import { checkState, decrypt, encrypt, newState } from "./crypto.ts";
import { parseGmailMessage, type GmailMessage } from "./gmail.ts";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

test("the refresh token is stored encrypted and round-trips; tampering is detected", () => {
  const t = "1//0gRefreshTokenValue-abc_123";
  const blob = encrypt(t);
  assert.ok(!blob.includes(t));
  assert.equal(decrypt(blob), t);
  assert.notEqual(encrypt(t), blob); // fresh IV each time
  const parts = blob.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decrypt(parts.join(".")));
});

test("OAuth state: only the browser that started the flow, within 10 minutes, with an untouched signature", () => {
  const { state, nonce } = newState();
  assert.equal(checkState(state, nonce), true);
  assert.equal(checkState(state, "other-nonce"), false);
  assert.equal(checkState(state, null), false);
  assert.equal(checkState(null, nonce), false);
  assert.equal(checkState(state.slice(0, -2) + "xx", nonce), false);
  assert.equal(checkState(state, nonce, -1), false); // expired
  assert.equal(checkState("a.b", nonce), false);
});

test("a Gmail message is parsed: multipart bodies, charsets, every address it was sent to, threading headers", () => {
  const m: GmailMessage = {
    id: "m1",
    threadId: "t1",
    internalDate: "1764583000000",
    labelIds: ["INBOX"],
    payload: {
      mimeType: "multipart/alternative",
      headers: [
        { name: "From", value: "Riya Kapoor <Riya@Example.com>" },
        { name: "To", value: '"GlowLeaf" <manager+inv-001.abc123defg@gmail.com>' },
        { name: "Cc", value: "boss@example.com, other@example.com" },
        { name: "Delivered-To", value: "manager@gmail.com" },
        { name: "Subject", value: "Re: [INV-001] GlowLeaf x Glow Serum" },
        { name: "Message-ID", value: "<CAF123@mail.gmail.com>" },
        { name: "In-Reply-To", value: "<glowleaf.x@gmail.com>" },
        { name: "References", value: "<a@x> <glowleaf.x@gmail.com>" },
        { name: "Auto-Submitted", value: "auto-replied" },
      ],
      parts: [
        { mimeType: "text/plain", headers: [{ name: "Content-Type", value: 'text/plain; charset="UTF-8"' }], body: { data: b64("Yes, ₹12,000 works!\n\nOn Mon wrote:\n> old") } },
        { mimeType: "text/html", body: { data: b64("<p>Yes</p>") } },
        { mimeType: "application/pdf", filename: "signed.pdf", body: { attachmentId: "att1" } },
      ],
    },
  };
  const p = parseGmailMessage(m);
  assert.equal(p.from, "riya@example.com");
  assert.ok(p.to.includes("manager+inv-001.abc123defg@gmail.com") && p.to.includes("boss@example.com") && p.to.includes("manager@gmail.com"));
  assert.equal(p.subject, "Re: [INV-001] GlowLeaf x Glow Serum");
  assert.match(p.text, /Yes, ₹12,000 works!/);
  assert.equal(p.html, "<p>Yes</p>");
  assert.equal(p.messageId, "CAF123@mail.gmail.com");
  assert.equal(p.inReplyTo, "glowleaf.x@gmail.com");
  assert.deepEqual(p.references, ["a@x", "glowleaf.x@gmail.com"]);
  assert.equal(p.headers["auto-submitted"], "auto-replied");
  assert.equal(p.threadId, "t1");
  assert.equal(p.internalDate, 1764583000000);
});

test("a single-part message and a missing body do not crash", () => {
  const single = parseGmailMessage({ id: "m2", threadId: "t2", payload: { mimeType: "text/plain", headers: [{ name: "From", value: "a@b.com" }], body: { data: b64("ok will do it") } } });
  assert.equal(single.text, "ok will do it");
  const none = parseGmailMessage({ id: "m3", threadId: "t3" });
  assert.equal(none.text, "");
  assert.equal(none.from, "");
});
