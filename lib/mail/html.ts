// Building blocks for the designed HTML emails. Email clients are picky: everything is
// table-based with inline styles, a single 560px column, and no web fonts or scripts.
// All dynamic text is HTML-escaped.

export const COLORS = {
  ink: "#0a1105",
  paper: "#f7f7f0",
  card: "#ffffff",
  mint: "#66c974",
  green: "#2f9e44",
  deep: "#1d6b2e",
  muted: "#5c6155",
  line: "#e4e4d8",
  amber: "#f2c14e",
  text: "#1b2217",
};

export const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const DISPLAY = "Impact,'Arial Narrow Bold','Arial Black',sans-serif";

export const LOGO_CID = "glowleaf-logo";
// Hosted (not attached) so every mail app shows it and no stray attachment appears.
export const LOGO_URL = `${(process.env.APP_BASE_URL || "https://glowleaf-psi.vercel.app").replace(/\/$/, "")}/glowleaf-leaf.png`;
export const TEST_NOTE_MARKER = "<!--TESTNOTE-->";

export function layout(o: { preheader: string; body: string; footer?: string }): string {
  const pre = esc(o.preheader);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>GlowLeaf</title></head>
<body style="margin:0;padding:0;background:${COLORS.paper};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.paper};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
<tr><td bgcolor="${COLORS.card}" style="background:${COLORS.card};border-top:5px solid ${COLORS.mint};border-radius:20px 20px 0 0;padding:20px 26px 6px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="vertical-align:middle;padding-right:10px;"><img src="${LOGO_URL}" width="36" height="36" alt="" style="display:block;border:0;width:36px;height:36px;"></td>
    <td style="vertical-align:middle;font-family:${DISPLAY};font-size:24px;letter-spacing:1px;text-transform:uppercase;color:${COLORS.ink};">GlowLeaf</td>
  </tr></table>
</td></tr>
<tr><td bgcolor="${COLORS.card}" style="background:${COLORS.card};border-radius:0 0 20px 20px;padding:14px 26px 28px;font-family:${SANS};color:${COLORS.text};">
${o.body}
</td></tr>
<tr><td style="padding:18px 8px 0;text-align:center;font-family:${SANS};font-size:12px;line-height:1.6;color:${COLORS.muted};">
${o.footer ?? `GlowLeaf &middot; Mumbai<br>Not for you? Just reply &ldquo;stop&rdquo; and we won&rsquo;t email you again.`}
</td></tr>
</table></td></tr></table>
${TEST_NOTE_MARKER}
</body></html>`;
}

export const eyebrow = (t: string, color = COLORS.deep) =>
  `<div style="font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:${color};margin:0 0 8px;">${esc(t)}</div>`;

export const h1 = (t: string) =>
  `<h1 style="margin:0 0 14px;font-family:${DISPLAY};font-weight:400;font-size:32px;line-height:1.05;letter-spacing:.5px;text-transform:uppercase;color:${COLORS.ink};">${esc(t)}</h1>`;

export const p = (t: string, o: { muted?: boolean; size?: number; mb?: number } = {}) =>
  `<p style="margin:0 0 ${o.mb ?? 16}px;font-family:${SANS};font-size:${o.size ?? 16}px;line-height:1.6;color:${o.muted ? COLORS.muted : COLORS.text};">${esc(t)}</p>`;

export const small = (t: string) => p(t, { muted: true, size: 13, mb: 10 });

/** A tidy fact card: label on the left, value on the right; the fee row is emphasised. */
export function card(rows: Array<{ label: string; value: string; big?: boolean }>): string {
  const tr = rows
    .map((r, i) => {
      const border = i < rows.length - 1 ? `border-bottom:1px solid ${COLORS.line};` : "";
      const val = r.big
        ? `<span style="font-family:${DISPLAY};font-size:30px;line-height:1;letter-spacing:.5px;color:${COLORS.deep};">${esc(r.value)}</span>`
        : `<span style="font-size:15px;font-weight:700;color:${COLORS.ink};">${esc(r.value)}</span>`;
      return `<tr><td valign="top" width="34%" style="padding:12px 14px;${border}font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${COLORS.muted};">${esc(r.label)}</td><td valign="top" style="padding:11px 14px;${border}font-family:${SANS};line-height:1.4;">${val}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.paper};border-radius:14px;margin:6px 0 22px;">${tr}</table>`;
}

export function button(label: string, href: string, kind: "primary" | "ghost" = "primary"): string {
  const bg = kind === "primary" ? COLORS.mint : "#ffffff";
  const fg = COLORS.ink;
  const border = kind === "primary" ? COLORS.mint : COLORS.ink;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 8px 10px 0;"><tr><td bgcolor="${bg}" style="background:${bg};border:2px solid ${border};border-radius:999px;"><a href="${esc(href)}" style="display:inline-block;padding:13px 26px;font-family:${SANS};font-size:15px;font-weight:700;color:${fg};text-decoration:none;">${esc(label)}</a></td></tr></table>`;
}

export function steps(items: string[]): string {
  const cells = items
    .map(
      (t, i) =>
        `<td valign="top" width="${Math.floor(100 / items.length)}%" style="padding:0 6px 0 0;font-family:${SANS};"><div style="font-family:${DISPLAY};font-size:20px;color:${COLORS.mint};line-height:1;">${i + 1}</div><div style="font-size:13px;line-height:1.4;color:${COLORS.text};margin-top:4px;">${esc(t)}</div></td>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 18px;border-top:1px solid ${COLORS.line};padding-top:14px;"><tr>${cells}</tr></table>`;
}

export function check(): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;"><tr><td bgcolor="${COLORS.mint}" width="40" height="40" align="center" style="background:${COLORS.mint};border-radius:20px;font-family:${SANS};font-size:22px;font-weight:700;color:${COLORS.ink};line-height:40px;">&#10003;</td></tr></table>`;
}

export function mailto(to: string, subject: string, body: string): string {
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A plain, easy list: one short line per point, no numbers or columns. */
export function bullets(items: string[]): string {
  const rows = items
    .map((t) => `<tr><td valign="top" width="22" style="padding:0 0 8px;font-family:${SANS};font-size:16px;line-height:1.5;color:${COLORS.deep};font-weight:700;">&#8226;</td><td style="padding:0 0 8px;font-family:${SANS};font-size:15px;line-height:1.5;color:${COLORS.text};">${esc(t)}</td></tr>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;">${rows}</table>`;
}
