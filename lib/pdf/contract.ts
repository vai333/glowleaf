// The PDF agreement that travels with each offer: what to do, by when, how much, and how payment works.
// Pure JavaScript (pdf-lib) with the built-in Helvetica fonts, so it runs anywhere, including Vercel.
// The fee and the terms come from the database and Settings, exactly as in the email.

import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { formatInr } from "../domain/money.ts";
import { paymentClauses, type Terms } from "../mail/terms.ts";
import { prettyDate } from "../mail/templates.ts";

export type ContractData = {
  kind: "OFFER" | "CONFIRMED";
  inviteCode: string;
  creatorName: string;
  creatorEmail: string;
  campaign: string;
  product: string;
  deliverable: string;
  postDeadline: string;
  fee: number;
  managerEmail: string;
  terms: Terms;
  date?: Date;
};

const C = {
  ink: rgb(0.039, 0.067, 0.02),
  paper: rgb(0.969, 0.969, 0.941),
  mint: rgb(0.4, 0.788, 0.455),
  green: rgb(0.184, 0.62, 0.267),
  deep: rgb(0.114, 0.42, 0.18),
  muted: rgb(0.36, 0.38, 0.33),
  line: rgb(0.894, 0.894, 0.847),
  amber: rgb(0.949, 0.757, 0.306),
  text: rgb(0.106, 0.133, 0.09),
  white: rgb(1, 1, 1),
};

// Standard PDF fonts only cover Latin-1; anything else (e.g. Devanagari in a name) becomes "?" instead of crashing.
const safe = (s: string) => String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₹/g, "Rs ").replace(/[^\x20-\x7e -ÿ–—•]/g, "?");

function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

const istDate = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(d);

export async function buildContractPdf(d: ContractData): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`GlowLeaf collaboration agreement ${d.inviteCode}`);
  doc.setAuthor("GlowLeaf");
  doc.setProducer("GlowLeaf");
  const stamp = d.date ?? new Date();
  doc.setCreationDate(stamp); // fixed dates keep the bytes identical when an email is retried
  doc.setModificationDate(stamp);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const W = 595.28;
  const H = 841.89;
  const M = 50;
  const CW = W - M * 2;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H;

  const leaf = (pg: PDFPage, x: number, top: number, size: number) => {
    const s = size / 64;
    pg.drawSvgPath("M12 52 C8 30 22 12 52 10 Z", { x, y: top, scale: s, color: C.mint });
    pg.drawSvgPath("M52 10 C54 38 38 54 12 52 Z", { x, y: top, scale: s, color: C.green });
    pg.drawSvgPath("M12 52 L50 12", { x, y: top, scale: s, borderColor: C.deep, borderWidth: 2.4 * s, borderLineCap: 1 });
    pg.drawSvgPath("M12 52 L5 60", { x, y: top, scale: s, borderColor: C.deep, borderWidth: 3.2 * s, borderLineCap: 1 });
  };

  const header = (pg: PDFPage) => {
    pg.drawRectangle({ x: 0, y: H - 86, width: W, height: 86, color: C.ink });
    leaf(pg, M, H - 24, 40);
    pg.drawText("GLOWLEAF", { x: M + 52, y: H - 54, size: 22, font: bold, color: C.paper });
    pg.drawText("Collaboration Agreement", { x: W - M - bold.widthOfTextAtSize("Collaboration Agreement", 11), y: H - 44, size: 11, font: bold, color: C.mint });
    const ref = `Ref ${d.inviteCode}`;
    pg.drawText(ref, { x: W - M - reg.widthOfTextAtSize(ref, 10), y: H - 60, size: 10, font: reg, color: C.paper });
  };
  header(page);
  y = H - 86 - 34;

  const newPage = () => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 30, width: W, height: 30, color: C.ink });
    page.drawText(`GlowLeaf  |  Agreement ${d.inviteCode}  |  continued`, { x: M, y: H - 20, size: 9, font: reg, color: C.paper });
    y = H - 30 - 36;
  };
  const ensure = (need: number) => {
    if (y - need < 70) newPage();
  };

  // Title + status badge
  page.drawText("Creator Collaboration Agreement", { x: M, y, size: 21, font: bold, color: C.ink });
  y -= 24;
  const when = istDate(d.date ?? new Date());
  const badgeText = d.kind === "CONFIRMED" ? `CONFIRMED on ${when}` : "OFFER  |  becomes final when you reply YES";
  const bw = bold.widthOfTextAtSize(badgeText, 9.5) + 20;
  page.drawRectangle({ x: M, y: y - 6, width: bw, height: 20, color: d.kind === "CONFIRMED" ? C.mint : C.amber });
  page.drawText(badgeText, { x: M + 10, y: y, size: 9.5, font: bold, color: C.ink });
  y -= 34;

  // Parties
  const half = (CW - 16) / 2;
  const box = (x: number, label: string, l1: string, l2: string) => {
    page.drawRectangle({ x, y: y - 56, width: half, height: 62, color: C.paper });
    page.drawText(label, { x: x + 12, y: y - 12, size: 8.5, font: bold, color: C.muted });
    page.drawText(safe(l1), { x: x + 12, y: y - 30, size: 12, font: bold, color: C.ink });
    page.drawText(safe(l2), { x: x + 12, y: y - 46, size: 9.5, font: reg, color: C.muted });
  };
  box(M, "THE BRAND", "GlowLeaf (Mumbai)", `Contact: ${d.managerEmail}`);
  box(M + half + 16, "THE CREATOR", d.creatorName, d.creatorEmail);
  y -= 82;

  // Key terms table
  const rows: Array<[string, string, boolean?]> = [
    ["Campaign", d.product],
    ["You will create", d.deliverable],
    ["Post by", prettyDate(d.postDeadline)],
    ["Fee", `Rs ${formatInr(d.fee)}`, true],
    ["Payment", d.terms.advancePercent > 0 ? `${d.terms.advancePercent}% on confirmation, balance within ${d.terms.paymentDays} days of posting` : `Within ${d.terms.paymentDays} days of your post going live`],
  ];
  const lw = 130;
  for (const [k, v, big] of rows) {
    const lines = wrap(v, big ? bold : reg, big ? 17 : 11, CW - lw - 24);
    const h = Math.max(30, lines.length * (big ? 21 : 15) + 14);
    ensure(h + 4);
    page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: C.paper, borderColor: C.line, borderWidth: 0.6 });
    page.drawText(k.toUpperCase(), { x: M + 12, y: y - 19, size: 8.5, font: bold, color: C.muted });
    lines.forEach((ln, i) => page.drawText(ln, { x: M + lw, y: y - (big ? 21 : 19) - i * (big ? 21 : 15), size: big ? 17 : 11, font: big ? bold : reg, color: big ? C.deep : C.ink }));
    y -= h;
  }
  y -= 22;

  const heading = (n: number, t: string) => {
    ensure(48);
    page.drawText(`${n}.  ${t}`, { x: M, y, size: 12.5, font: bold, color: C.ink });
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: M + 42, y }, thickness: 2, color: C.mint });
    y -= 15;
  };
  const para = (t: string, o: { bullet?: boolean } = {}) => {
    const lines = wrap(t, reg, 10.5, CW - (o.bullet ? 14 : 0));
    ensure(lines.length * 14 + 6);
    lines.forEach((ln, i) => {
      if (o.bullet && i === 0) page.drawText("•", { x: M + 2, y, size: 10.5, font: bold, color: C.deep });
      page.drawText(ln, { x: M + (o.bullet ? 14 : 0), y, size: 10.5, font: reg, color: C.text });
      y -= 14;
    });
    y -= 5;
  };

  heading(1, "What you will do");
  para(`Create and publish ${d.deliverable} for ${d.product} on your own channel(s). Keep the content original, follow the short brief our brand manager sends after confirmation, and show the product honestly.`);
  heading(2, "Timeline");
  para(`Your post goes live by ${prettyDate(d.postDeadline)}.`, { bullet: true });
  para(`Keep it live for at least ${d.terms.liveDays} days.`, { bullet: true });
  para(`Send the link to ${d.managerEmail} once it is live.`, { bullet: true });
  heading(3, "Fee and payment");
  for (const c of paymentClauses(d.fee, d.terms, d.managerEmail)) para(c, { bullet: true });
  heading(4, "Honest, clearly marked content");
  para("Mark the post clearly as a paid collaboration (for example #ad or #collab), as the ASCI influencer guidelines require, and share only your genuine experience of the product.");
  heading(5, "Your content and rights");
  para("You keep ownership of your content. This agreement covers publishing on your own channels only. It does not include exclusivity, paid-ads or whitelisting use, or reuse of your content by GlowLeaf. If either side wants any of these, it needs a separate written agreement with the brand manager.");
  heading(6, "Changes and cancellation");
  para(`Either side may cancel before the post goes live by emailing ${d.managerEmail}. No fee is due for work that has not been delivered. If the deliverables or the deadline need to change, we agree it in writing first.`);
  heading(7, d.kind === "CONFIRMED" ? "Acceptance" : "How to accept");
  if (d.kind === "CONFIRMED") {
    para(`${d.creatorName} accepted this agreement by email reply, and it was confirmed on ${when} at a fee of Rs ${formatInr(d.fee)}. This is the final agreement for ${d.inviteCode}.`);
  } else {
    para(`Reply YES to the email this agreement came with (or any clear message such as "OK, I'll do it"). No signature is needed. Your reply, with its date and time, is your acceptance of this agreement at a fee of Rs ${formatInr(d.fee)}. Until then nothing is agreed.`);
  }

  // footers
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const t = `GlowLeaf  |  Mumbai  |  ${d.inviteCode}  |  Page ${i + 1} of ${pages.length}`;
    pg.drawLine({ start: { x: M, y: 46 }, end: { x: W - M, y: 46 }, thickness: 0.6, color: C.line });
    pg.drawText(t, { x: M, y: 32, size: 8.5, font: reg, color: C.muted });
  });

  return Buffer.from(await doc.save());
}
