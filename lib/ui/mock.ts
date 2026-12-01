// Fixture backend for visual checks. Shapes match docs/API.md exactly.
import type {
  Watch,
  AppStatus,
  Counts,
  Decision,
  Draft,
  DraftRow,
  GoogleStatus,
  Invitation,
  InvitationDetail,
  Message,
  RunDetail,
  RunSummary,
  UploadError,
} from "./types";

const MIN = 60_000;
const START = Date.now() - 47 * MIN; // run "uploaded" 47 minutes ago
const at = (minsAfterStart: number) => new Date(START + minsAfterStart * MIN).toISOString();
const inMin = (mins: number) => new Date(Date.now() + mins * MIN).toISOString();

type Seed = {
  n: number;
  name: string;
  niche: string;
  std: number;
  max: number;
  status: Invitation["status"];
  stage?: Invitation["stage"];
  agreed?: number;
  cur?: number;
  next?: { text: string; mins: number };
  esc?: { reason: string; quote: string };
  opted?: boolean;
  email?: string;
  watch?: Watch;
};

const SEEDS: Seed[] = [
  { n: 1, name: "Aanya Kapoor", niche: "skincare", std: 12000, max: 15000, status: "CONFIRMED", agreed: 12000 },
  { n: 2, name: "Rohan Mehta", niche: "men's grooming", std: 9000, max: 11000, status: "CONFIRMED", agreed: 10000, cur: 10000 },
  { n: 3, name: "Priya Nair", niche: "GRWM", std: 15000, max: 18000, status: "AWAITING", stage: "OFFER_SENT", next: { text: "Send one reminder if still silent", mins: 3 } },
  { n: 4, name: "Sana Qureshi", niche: "beauty reviews", std: 8000, max: 10000, status: "ESCALATED", esc: { reason: "Asked for exclusivity, which is not covered by the brief", quote: "Happy to do it, but I'd want exclusivity for 3 months, no other skincare brands." } },
  { n: 5, name: "Karthik Iyer", niche: "wellness", std: 7000, max: 9000, status: "DECLINED" },
  { n: 6, name: "Ishita Bose", niche: "dermatology tips", std: 18000, max: 22000, status: "AWAITING", stage: "COUNTER_SENT", cur: 22000, next: { text: "Polite decline if they still want more", mins: 43 } },
  { n: 7, name: "Meera Joshi", niche: "Hindi lifestyle", std: 6000, max: 8000, status: "AWAITING", stage: "CLARIFICATION_ASKED", next: { text: "Mark No response if still silent", mins: 38 }, watch: { level: "info", escalated: false, signals: [{ code: "OTHER_OFFERS", level: "info", label: "Mentions other offers (information only)", quote: "another brand offered me 25k for the same work" }] } },
  { n: 8, name: "Arjun Singh", niche: "fitness", std: 10000, max: 12000, status: "NO_RESPONSE" },
  { n: 9, name: "Tanvi Deshmukh", niche: "Marathi beauty", std: 5000, max: 6500, status: "AWAITING", stage: "REMINDER_SENT", next: { text: "Mark No response if still silent", mins: 23 } },
  { n: 10, name: "Farhan Sheikh", niche: "grooming", std: 11000, max: 13000, status: "ESCALATED", esc: { reason: "Asked for the right to reuse content in ads, which is not covered by the brief", quote: "Fine with 11k. Can Glowleaf also run my reel as a paid ad? What would the usage fee be?" } },
  { n: 11, name: "Divya Reddy", niche: "Telugu skincare", std: 9500, max: 12000, status: "AWAITING", stage: "CONFIRM_ASKED", cur: 11000, next: { text: "Send one reminder if still silent", mins: 12 } },
  { n: 12, name: "Neha Gupta", niche: "mom-care", std: 8500, max: 10500, status: "DECLINED", opted: true },
  { n: 13, name: "Kavya Menon", niche: "clean beauty", std: 9000, max: 11000, status: "ESCALATED", esc: { reason: "Hesitation in the reply", quote: "I guess, will try. Not fully sure about the timeline though." }, watch: { level: "doubt", escalated: true, signals: [{ code: "HESITATION", level: "doubt", label: "Hesitation", quote: "I guess, will try" }] } },
  { n: 14, name: "Rahul Verma", niche: "men's skincare", std: 10000, max: 12000, status: "ESCALATED", esc: { reason: "Complaint or anger in the reply", quote: "This is unacceptable, I will talk to my lawyer about how you contacted me." }, watch: { level: "alarm", escalated: true, signals: [{ code: "COMPLAINT", level: "alarm", label: "Complaint or anger", quote: "This is unacceptable, I will talk to my lawyer" }] } },
];

const handled = new Set<string>();
const attached = new Set<string>();

const DELIVERY_PROBLEM =
  "Google isn't connected, so this email wasn't sent. Connect your Google account in Settings and GlowLeaf will send it automatically.";

function reasonFor(s: Seed): string | null {
  const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  if (s.opted) return "The creator asked not to be emailed again. GlowLeaf stopped straight away and will never email them again.";
  switch (s.status) {
    case "CONFIRMED":
      return `Confirmed at ${rs(s.agreed ?? s.std)}. The creator clearly said yes to this fee, and it is within what you approved (up to ${rs(s.max)}).`;
    case "ESCALATED":
      return `${s.esc?.reason ?? "The creator asked for something outside your brief"}. This isn't covered by the brief, so GlowLeaf neither agreed nor said no. It sent you an email so you can decide.`;
    case "DECLINED":
      return "The creator said they aren't interested.";
    case "NO_RESPONSE":
      return s.n === 8
        ? `GlowLeaf could not send the first email to this creator. ${DELIVERY_PROBLEM}`
        : "The creator never replied, even after one reminder. GlowLeaf stopped and won't contact them again.";
    case "AWAITING":
      if (s.stage === "COUNTER_SENT") return `The creator asked for ${rs(25000)}, above your approved maximum of ${rs(s.max)}. GlowLeaf offered ${rs(s.max)} once and is waiting for their answer. It will never go higher.`;
      if (s.stage === "CONFIRM_ASKED") return `The creator asked for ${rs(s.cur ?? s.std)}, which is within your approved range. GlowLeaf agreed and asked them to reply YES to confirm. It is only a deal once they say yes.`;
      if (s.stage === "CLARIFICATION_ASKED") return "Yes without naming a fee, so GlowLeaf asked one simple question to be sure. It never guesses about money.";
      if (s.stage === "REMINDER_SENT") return "The creator hasn't replied, so GlowLeaf sent its one reminder. It won't send another.";
      return `The first email offered ${rs(s.std)}. GlowLeaf is waiting for a reply.`;
    default:
      return null;
  }
}

function buildInvitations(): Invitation[] {
  return SEEDS.map((s) => {
    const code = `INV-${String(s.n).padStart(3, "0")}`;
    return {
      id: `inv-${s.n}`,
      inviteCode: code,
      creatorName: s.name,
      creatorEmail: s.email ?? `${s.name.split(" ")[0].toLowerCase()}@example.com`,
      niche: s.niche,
      product: "Vitamin C Serum",
      deliverable: "1 Reel + 3 Stories",
      postDeadline: "2026-12-12",
      status: s.status,
      stage: s.status === "AWAITING" ? (s.stage ?? "OFFER_SENT") : null,
      standardFee: s.std,
      maxFee: s.max,
      currentFee: s.cur ?? s.std,
      agreedFee: s.agreed ?? null,
      optedOut: !!s.opted,
      nextAction: s.next ? { text: s.next.text, at: inMin(s.next.mins) } : null,
      escalationReason: s.esc?.reason ?? null,
      escalationQuote: s.esc?.quote ?? null,
      escalationHandled: handled.has(`inv-${s.n}`),
      lastActivityAt: at(2 + s.n * 3),
      reason: reasonFor(s),
      deliveryProblem: s.n === 8 ? DELIVERY_PROBLEM : null,
      watch: s.watch ?? null,
    };
  });
}

function counts(invs: Invitation[]): Counts {
  const c: Counts = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, IN_PROGRESS: 0 };
  for (const i of invs) {
    if (i.status === "QUEUED" || i.status === "AWAITING") c.IN_PROGRESS++;
    else c[i.status]++;
  }
  return c;
}

// ---- Google connection states for visual checks: ?google=none|configured|connected|problem (remembered per session)
export type MockGoogle = "none" | "configured" | "connected" | "problem";
let googleOverride: MockGoogle | null = null;
export function mockGoogleMode(): MockGoogle {
  if (googleOverride) return googleOverride;
  if (typeof window === "undefined") return "connected";
  try {
    const q = new URL(window.location.href).searchParams.get("google");
    if (q === "none" || q === "configured" || q === "connected" || q === "problem") {
      sessionStorage.setItem("glowleaf-mock-google", q);
      return q;
    }
    const s = sessionStorage.getItem("glowleaf-mock-google");
    if (s === "none" || s === "configured" || s === "connected" || s === "problem") return s;
  } catch {}
  return "connected";
}

function mockGoogleStatus(): GoogleStatus {
  const m = mockGoogleMode();
  return {
    configured: m !== "none",
    connected: m === "connected",
    email: m === "connected" || m === "problem" ? "manager@gmail.com" : null,
    connectedAt: m === "connected" ? new Date(Date.now() - 3 * 3600_000).toISOString() : null,
    problem: m === "problem" ? "Google sign-in expired or was revoked. Please reconnect so GlowLeaf can keep sending and reading email." : null,
    redirectUri: "http://localhost:3800/api/google/callback",
  };
}

type MockSettingsValues = {
  senderName: string; emailMode: "live" | "dry"; devRedirectTo: string; googleClientId: string;
  reminderSeconds: number; finalSeconds: number; deadlineSeconds: number; llmModel: string; demoMode: boolean;
  paymentDays: number; advancePercent: number; liveDays: number; aiCopy: boolean; evalSensitivity: "off" | "balanced" | "strict";
};
const mockSettingsSaved: Partial<MockSettingsValues> = {};
function mockSettingsView() {
  const m = mockGoogleMode();
  const values: MockSettingsValues = {
    senderName: "GlowLeaf", emailMode: "live", devRedirectTo: "you@example.com",
    googleClientId: m === "none" ? "" : "1234567890-abcdefg.apps.googleusercontent.com",
    reminderSeconds: 2400, finalSeconds: 5400, deadlineSeconds: 6300, llmModel: "google/gemini-2.5-flash", demoMode: false,
    paymentDays: 15, advancePercent: 0, liveDays: 30, aiCopy: true, evalSensitivity: "strict",
    ...mockSettingsSaved,
  };
  const sources: Record<string, "saved" | "env" | "default"> = {};
  for (const k of Object.keys(values)) sources[k] = k in mockSettingsSaved ? "saved" : "default";
  return {
    ok: true,
    values,
    sources,
    secrets: {
      googleClientSecret: { set: m !== "none", source: m !== "none" ? ("saved" as const) : ("none" as const) },
      openrouterKey: { set: false, source: "none" as const },
    },
  };
}

export function mockStatus(): AppStatus {
  return {
    demoMode: false,
    emailMode: (mockSettingsSaved.emailMode as "live" | "dry" | undefined) ?? "live",
    google: mockGoogleStatus(),
    llm: "fallback",
    devRedirect: "you@example.com",
    lastTickAt: new Date(Date.now() - 40_000).toISOString(),
    serverTime: new Date().toISOString(),
    timers: { reminderSeconds: 2400, finalSeconds: 5400, deadlineSeconds: 6300 },
  };
}

export function mockRunDetail(): RunDetail {
  const invitations = buildInvitations();
  const inProg = invitations.filter((i) => i.nextAction).map((i) => i.nextAction!.at).sort();
  return {
    run: {
      id: "mock",
      campaign: "Glow Serum Launch",
      fileName: "glow-serum-launch.xlsx",
      status: "ACTIVE",
      managerEmails: ["manager@glowleaf.in"],
      uploadedAt: at(0),
      deadlineAt: at(105),
      completedAt: null,
      summarySentAt: null,
      summaries: [],
    },
    counts: counts(invitations),
    committed: invitations.reduce((a, i) => a + (i.status === "CONFIRMED" ? (i.agreedFee ?? 0) : 0), 0),
    nextCheckAt: inProg[0] ?? null,
    invitations,
    deliveryProblems: invitations
      .filter((i) => i.deliveryProblem)
      .map((i) => ({ inviteCode: i.inviteCode, creatorName: i.creatorName, text: i.deliveryProblem as string })),
    unmatched: attached.has("u1")
      ? []
      : [
          {
            id: "u1",
            fromEmail: "priya.n@gmail.com",
            subject: "Re: Collab invite",
            snippet: "Hi, sorry for the delay, can we talk about the fee for the serum reel?",
            receivedAt: at(40),
          },
        ],
  };
}

export function mockRuns(): { runs: RunSummary[] } {
  const d = mockRunDetail();
  return {
    runs: [
      {
        id: "mock",
        campaign: d.run.campaign,
        fileName: d.run.fileName,
        status: d.run.status,
        uploadedAt: d.run.uploadedAt,
        deadlineAt: d.run.deadlineAt,
        total: d.invitations.length,
        counts: d.counts,
      },
    ],
  };
}

function out(id: string, kind: string, subject: string, body: string, m: number): Message {
  const attachment = kind === "ACCEPT" ? "CONFIRMED" : ["OPENER", "CONFIRM_ASK", "COUNTER"].includes(kind) ? "OFFER" : null;
  return { id, direction: "out", kind, subject, body, at: at(m), sendState: "sent", matchedBy: null, flags: [], sendProblem: null, hasHtml: kind !== "SUMMARY", attachment };
}
function inn(id: string, body: string, m: number, flags: string[] = []): Message {
  return {
    id,
    direction: "in",
    kind: "REPLY",
    subject: "Re: [INV] Glowleaf x Vitamin C Serum: collab invite",
    body,
    at: at(m),
    sendState: null,
    matchedBy: "token",
    flags,
    hasHtml: false,
    attachment: null,
  };
}

export function mockInvitation(id: string): InvitationDetail | null {
  const invitation = buildInvitations().find((i) => i.id === id);
  if (!invitation) return null;
  const code = invitation.inviteCode;
  const first = invitation.creatorName.split(" ")[0];
  const opener = out(
    `${id}-m1`,
    "OPENER",
    `[${code}] Glowleaf x Vitamin C Serum: collab invite`,
    `Hi ${first}, I'm from Glowleaf, a Mumbai skincare brand. We love your ${invitation.niche} content and would like to work with you on Vitamin C Serum.\n\nThe brief: 1 Reel + 3 Stories, live by 12 Dec. Our fee is ₹${invitation.standardFee.toLocaleString("en-IN")}.\n\nIf that works, please reply "YES, ₹${invitation.standardFee.toLocaleString("en-IN")}" and we'll lock it in. No worries if it's not a fit.\n\nThanks, Team Glowleaf`,
    1,
  );
  if (invitation.id === "inv-8") {
    opener.sendState = "failed";
    opener.sendProblem = DELIVERY_PROBLEM;
  }
  const messages: Message[] = [opener];
  const decisions: Decision[] = [];

  if (invitation.status === "ESCALATED") {
    messages.push(inn(`${id}-m2`, invitation.escalationQuote ?? "", 18));
    messages.push(
      out(`${id}-m3`, "HOLD", `[${code}] Glowleaf x Vitamin C Serum: we'll come back to you`, `Hi ${first}, thanks for flagging that. I've passed it to our brand team and they'll come back to you directly.\n\nTeam Glowleaf`, 19),
    );
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "EXTRA_TERMS",
      amount: null,
      rule: "Request not covered by the brief: neither accepted nor declined, escalated to the manager",
      capCheck: null,
      decidedBy: "rules",
      classifiedBy: "ai",
      at: at(18),
    });
  } else if (invitation.status === "CONFIRMED") {
    const fee = invitation.agreedFee ?? invitation.standardFee;
    messages.push(inn(`${id}-m2`, `Yes, ₹${fee.toLocaleString("en-IN")} works for me. Happy to do it!`, 9));
    messages.push(
      out(`${id}-m3`, "CONFIRM", `[${code}] Thank you, you're confirmed: Glowleaf x Vitamin C Serum`, `Hi ${first}, wonderful, you're confirmed! 1 Reel + 3 Stories for Vitamin C Serum, ₹${fee.toLocaleString("en-IN")}, live by 12 Dec.\n\nTeam Glowleaf`, 10),
    );
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "YES_AT_FEE",
      amount: fee,
      rule: fee <= invitation.standardFee ? "Clear yes at or below the standard fee: confirmed" : "Clear yes to a fee within the approved cap: confirmed",
      capCheck: { ask: fee, standard: invitation.standardFee, max: invitation.maxFee, ok: true },
      decidedBy: "rules",
      classifiedBy: "ai",
      at: at(9),
    });
  } else if (invitation.stage === "COUNTER_SENT") {
    messages.push(inn(`${id}-m2`, "Thanks! My usual rate is 25k for a reel plus stories. Can you do that?", 20));
    messages.push(
      out(`${id}-m3`, "COUNTER", `[${code}] Our final offer: Glowleaf x Vitamin C Serum`, `Hi ${first}, thank you for sharing your rate. The most we can do for this collaboration is ₹${invitation.maxFee.toLocaleString("en-IN")}, for 1 Reel + 3 Stories by 12 Dec. If that works, reply "YES, ₹${invitation.maxFee.toLocaleString("en-IN")}" and we're set.\n\nTeam Glowleaf`, 21),
    );
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "COUNTER_ASK",
      amount: 25000,
      rule: "Ask is above the approved maximum: counter once at the maximum",
      capCheck: { ask: 25000, standard: invitation.standardFee, max: invitation.maxFee, ok: false },
      decidedBy: "rules",
      classifiedBy: "ai",
      at: at(20),
    });
  } else if (invitation.stage === "REMINDER_SENT") {
    messages.push(
      out(`${id}-m2`, "REMINDER", `[${code}] Quick reminder: Glowleaf x Vitamin C Serum`, `Hi ${first}, just a gentle nudge on our note about Vitamin C Serum. If you're in, reply "YES, ₹${invitation.standardFee.toLocaleString("en-IN")}". If not, a quick "no" helps us plan.\n\nTeam Glowleaf`, 30),
    );
  } else if (invitation.stage === "CLARIFICATION_ASKED") {
    messages.push(inn(`${id}-m2`, "Dekhte hain... another brand offered me 25k for the same work, let me think.", 25));
    messages.push(
      out(`${id}-m3`, "CLARIFICATION", `[${code}] One quick question: Glowleaf x Vitamin C Serum`, `Hi ${first}, thanks for replying! So we get it right: are you happy to do 1 Reel + 3 Stories at ₹${invitation.standardFee.toLocaleString("en-IN")}? A simple yes or no is perfect.\n\nTeam Glowleaf`, 26),
    );
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "UNCLEAR",
      amount: null,
      rule: "Reply is not a clear yes or no: ask for clarification once",
      capCheck: null,
      decidedBy: "rules",
      classifiedBy: "ai",
      at: at(25),
    });
  } else if (invitation.stage === "CONFIRM_ASKED") {
    messages.push(inn(`${id}-m2`, "Sounds good, but can you do 11k?", 12));
    messages.push(
      out(`${id}-m3`, "ACCEPT_ACK", `[${code}] Confirming your fee: Glowleaf x Vitamin C Serum`, `Hi ${first}, thanks for being upfront. ₹11,000 works for us. Please reply "YES, ₹11,000" and we'll finalise.\n\nTeam Glowleaf`, 13),
    );
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "COUNTER_ASK",
      amount: 11000,
      rule: "Ask is above standard and within the approved cap: agree, then ask for a clear YES",
      capCheck: { ask: 11000, standard: invitation.standardFee, max: invitation.maxFee, ok: true },
      decidedBy: "rules",
      classifiedBy: "keywords",
      at: at(12),
    });
  } else if (invitation.status === "DECLINED" && invitation.optedOut) {
    messages.push(inn(`${id}-m2`, "Please stop emailing me.", 7));
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "OPT_OUT",
      amount: null,
      rule: "Creator asked not to be emailed: no further emails, ever",
      capCheck: null,
      decidedBy: "rules",
      classifiedBy: "keywords",
      at: at(7),
    });
  } else if (invitation.status === "DECLINED") {
    messages.push(inn(`${id}-m2`, "Thanks for thinking of me but I'll pass on this one.", 15));
    decisions.push({
      id: `${id}-d1`,
      messageId: `${id}-m2`,
      intent: "DECLINE",
      amount: null,
      rule: "Creator declined: closed as Declined",
      capCheck: null,
      decidedBy: "rules",
      classifiedBy: "ai",
      at: at(15),
    });
  } else if (invitation.status === "NO_RESPONSE") {
    messages.push(
      out(`${id}-m2`, "REMINDER", `[${code}] Quick reminder: Glowleaf x Vitamin C Serum`, `Hi ${first}, just a gentle nudge on our note about Vitamin C Serum.\n\nTeam Glowleaf`, 30),
    );
  }

  if (invitation.watch && decisions[0]) decisions[0].evaluation = { level: invitation.watch.level, signals: invitation.watch.signals };

  messages.push(...(managerSent[id] ?? []));
  const optedOut = invitation.optedOut;
  return {
    invitation: {
      ...invitation,
      campaign: "Glow Serum Launch",
      managerEmail: "manager@glowleaf.in",
      canWrite: !optedOut,
      writeBlockedReason: optedOut ? "This creator asked not to be emailed again." : null,
      replyContext: { request: invitation.escalationQuote ?? null, reason: invitation.escalationReason ?? null },
    },
    messages,
    decisions,
  };
}

const CREATOR_HEADERS = ["Creator ID", "Name", "Email", "Niche", "Standard Fee", "Max Approved Fee"];
const INVITE_HEADERS = ["Invite ID", "Creator", "Campaign", "Product", "Deliverable", "Posting Deadline", "Brand Manager Email"];

function badDraft(): Draft {
  const creators: DraftRow[] = [
    ["C-001", "Aanya Kapoor", "aanya@example.com", "skincare", "12000", "15000"],
    ["C-002", "Rohan Mehta", "rohan@example.com", "grooming", "9000", "11000"],
    ["C-003", "Priya Nair", "", "GRWM", "15000", "18000"],
    ["C-004", "Sana Qureshi", "sana@example.com", "beauty", "9000", "8000"],
    ["C-005", "Karthik Iyer", "karthik@example.com", "wellness", "twelve", "9000"],
  ].map((cells, i) => ({ row: i + 2, cells }));
  const invitations: DraftRow[] = [
    ["INV-001", "C-001", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-15", "manager@glowleaf.in"],
    ["INV-002", "C-002", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-15", "manager@glowleaf.in"],
    ["INV-003", "C-003", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-15", ""],
    ["INV-004", "C-099", "Glow Serum Launch", "Vitamin C Serum", "1 Reel + 3 Stories", "2026-12-15", "manager@glowleaf.in"],
  ].map((cells, i) => ({ row: i + 2, cells }));
  return { creators: { headers: CREATOR_HEADERS, rows: creators, found: true }, invitations: { headers: INVITE_HEADERS, rows: invitations, found: true } };
}

function err(
  code: string,
  table: "creators" | "invitations",
  row: number,
  field: string,
  message: string,
  why: string,
  fix: string,
): UploadError {
  return { code, sheet: table === "creators" ? "Creators" : "Invitations", row, field, table, message, where: `${table === "creators" ? "Creators" : "Invitations"} list, row ${row}, "${field}"`, why, fix };
}

/** A tiny stand-in for the real validator so the editor can be exercised without a backend. */
function mockCheck(d: Draft): UploadError[] {
  const out: UploadError[] = [];
  const ids = new Set(d.creators.rows.map((r) => r.cells[0].trim().toLowerCase()));
  for (const r of d.creators.rows) {
    const row = r.row ?? 0;
    if (!r.cells[2].trim())
      out.push(err("E08", "creators", row, "Email", `Sheet "Creators", row ${row}, "Email" is blank for ${r.cells[1]}, so they cannot be reached.`, "We have no email address for this creator, so GlowLeaf has no way to contact them.", "Type the creator's email address."));
    const std = Number(r.cells[4].replace(/[^\d.]/g, ""));
    const max = Number(r.cells[5].replace(/[^\d.]/g, ""));
    if (!/^[\d,₹\s.]+$/.test(r.cells[4].trim()) || !std)
      out.push(err("E09", "creators", row, "Standard Fee", `Sheet "Creators", row ${row}, "Standard Fee" "${r.cells[4]}" isn't a whole rupee amount.`, "Fees must be plain rupee amounts so GlowLeaf can compare them with the creator's ask. Words or odd symbols can't be compared safely.", "Type digits only, like 12000. (₹, commas and 12k are fine too.)"));
    else if (max && std > max)
      out.push(err("E11", "creators", row, "Standard Fee", `Sheet "Creators", row ${row}, "Standard Fee" ${std} is higher than the Max Approved Fee ${max}.`, "The highest approved fee is lower than the usual fee. GlowLeaf treats the highest fee as a hard limit it never goes above, so the two numbers don't make sense together.", "Make the Max Approved Fee equal to or higher than the Standard Fee (or fix whichever one is typed wrong)."));
  }
  for (const r of d.invitations.rows) {
    const row = r.row ?? 0;
    if (!ids.has(r.cells[1].trim().toLowerCase()))
      out.push(err("E15", "invitations", row, "Creator", `Sheet "Invitations", row ${row}: creator "${r.cells[1]}" is not on the Creators sheet.`, "This invitation points to a creator who isn't on your Creators list, so GlowLeaf doesn't know who to email or what fee limit applies.", "Correct the creator on this row, or add that creator to the Creators list."));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.cells[6].trim()))
      out.push(err("E20", "invitations", row, "Brand Manager Email", `Sheet "Invitations", row ${row}: the invitation has no brand manager email, so there is nobody to report to.`, "The brand manager receives the escalations and the final summary. Without a valid address, nobody would hear back.", "Type the brand manager's email address, like name@company.com."));
  }
  return out;
}

export type MockResult = { status: number; data: unknown };

// Emails the "manager" sends from the drawer in mock mode, so the thread updates.
const managerSent: Record<string, Message[]> = {};

export function mockRequest(url: string, method: string, body?: BodyInit | null): MockResult {
  const path = url.split("?")[0];
  if (method === "GET") {
    if (path === "/api/status") return { status: 200, data: mockStatus() };
    if (path === "/api/settings") return { status: 200, data: mockSettingsView() };
    if (path === "/api/runs") return { status: 200, data: mockRuns() };
    if (path.startsWith("/api/runs/")) {
      const id = path.split("/")[3];
      return id === "mock" ? { status: 200, data: mockRunDetail() } : { status: 404, data: { ok: false } };
    }
    if (path.startsWith("/api/invitations/")) {
      const d = mockInvitation(path.split("/")[3]);
      return d ? { status: 200, data: d } : { status: 404, data: { ok: false } };
    }
    return { status: 404, data: { ok: false } };
  }
  if (path === "/api/settings" && method === "PUT") {
    try {
      const b = JSON.parse(String(body ?? "{}")) as Record<string, unknown>;
      for (const [k, v] of Object.entries(b)) {
        if (k === "googleClientSecret") {
          if (googleOverride === null && mockGoogleMode() === "none") googleOverride = "configured";
          continue;
        }
        if (k === "openrouterKey") continue;
        if (v === null) delete (mockSettingsSaved as Record<string, unknown>)[k];
        else (mockSettingsSaved as Record<string, unknown>)[k] = v;
      }
      if (typeof b.googleClientId === "string" && b.googleClientId && mockGoogleMode() === "none") googleOverride = "configured";
    } catch {}
    return { status: 200, data: mockSettingsView() };
  }
  if (path === "/api/google/disconnect") {
    googleOverride = "configured";
    return { status: 200, data: { ok: true } };
  }
  if (path === "/api/google/test-email") {
    const g = mockGoogleStatus();
    return g.connected
      ? { status: 200, data: { ok: true, message: `Sent a test email to ${g.email}` } }
      : { status: 200, data: { ok: false, message: "Google isn't connected yet, so no test email could be sent." } };
  }
  if (path === "/api/upload/fix") {
    let b: { creators?: { rows: DraftRow[] }; invitations?: { rows: DraftRow[] } } = {};
    try {
      b = JSON.parse(String(body ?? "{}"));
    } catch {}
    const draft: Draft = {
      creators: { headers: CREATOR_HEADERS, rows: b.creators?.rows ?? [], found: true },
      invitations: { headers: INVITE_HEADERS, rows: b.invitations?.rows ?? [], found: true },
    };
    const errors = mockCheck(draft);
    if (errors.length) return { status: 422, data: { ok: false, errors, draft } };
    return { status: 200, data: { ok: true, runId: "mock", warnings: [] } };
  }
  if (path === "/api/upload") {
    const name = body instanceof FormData ? ((body.get("file") as File | null)?.name ?? "") : "";
    if (/bad/i.test(name)) {
      const draft = badDraft();
      return { status: 422, data: { ok: false, errors: mockCheck(draft), draft } };
    }
    if (/wrong|\.pdf$|\.csv$/i.test(name)) {
      const e: UploadError = {
        code: "E01",
        sheet: null,
        row: null,
        field: null,
        table: null,
        message: `Unsupported file type. Please upload Excel, Apple Numbers or a Google Sheets link. Nothing was sent.`,
        where: "The whole file",
        why: "GlowLeaf reads Excel, Apple Numbers or Google Sheets files, and this is a different kind of file.",
        fix: "Save your list as Excel (.xlsx) or Numbers, or paste a Google Sheets link instead.",
      };
      return { status: 422, data: { ok: false, errors: [e], draft: null } };
    }
    if (/dup/i.test(name)) {
      return { status: 409, data: { ok: false, duplicate: true, runId: "mock", message: "This exact file was already uploaded." } };
    }
    return { status: 200, data: { ok: true, runId: "mock", warnings: [] } };
  }
  if (path === "/api/inbound/attach") {
    attached.add("u1");
    return { status: 200, data: { ok: true } };
  }
  if (/^\/api\/invitations\/[^/]+\/draft-email$/.test(path)) {
    const id = path.split("/")[3];
    let b: { stance?: string; notes?: string } = {};
    try {
      b = JSON.parse(String(body ?? "{}"));
    } catch {}
    const inv = mockInvitation(id)?.invitation;
    const first = (inv?.creatorName ?? "there").split(" ")[0];
    const lines: Record<string, string> = {
      agree: "Thank you for flagging that. We're happy to say yes to your request, and our brand manager will confirm the details with you shortly.",
      decline: "Thank you for asking. We can't include that in this collaboration, so we'll keep to the original terms. We'd love to work together on those.",
      ask: "Thank you for flagging that. Could you tell us a little more about what you have in mind, so we can come back to you properly?",
      custom: "Thank you for flagging that. We can offer the following terms for this collaboration:",
    };
    const note = (b.notes ?? "").trim();
    return {
      status: 200,
      data: {
        ok: true,
        by: "template",
        subject: `[${inv?.inviteCode ?? "INV-000"}] GlowLeaf x Vitamin C Serum: your request`,
        body: `Hi ${first},\n\n${lines[b.stance ?? "custom"] ?? lines.custom}${note ? `\n\n${note}` : ""}\n\nBest,\nGlowLeaf brand team`,
      },
    };
  }
  if (/^\/api\/invitations\/[^/]+\/send-email$/.test(path)) {
    const id = path.split("/")[3];
    let b: { subject?: string; body?: string; confirmAboveCap?: boolean } = {};
    try {
      b = JSON.parse(String(body ?? "{}"));
    } catch {}
    const text = String(b.body ?? "");
    if (/25[,]?000/.test(text) && !b.confirmAboveCap) {
      return {
        status: 409,
        data: { ok: false, warning: "above_cap", message: "Your email offers ₹25,000, which is above the most you approved for this creator.", maxFee: 15000, amounts: [25000] },
      };
    }
    if (text.trim().split(/\s+/).length < 3) return { status: 422, data: { ok: false, message: "Write at least a few words before sending." } };
    const msg: Message = {
      id: `${id}-mgr-${(managerSent[id]?.length ?? 0) + 1}`,
      direction: "out",
      kind: `MANAGER_${(managerSent[id]?.length ?? 0) + 1}`,
      subject: String(b.subject ?? ""),
      body: text,
      at: new Date().toISOString(),
      sendState: "sent",
      matchedBy: null,
      flags: [],
      hasHtml: false,
    };
    managerSent[id] = [...(managerSent[id] ?? []), msg];
    return { status: 200, data: { ok: true, messageId: msg.id } };
  }
  if (/^\/api\/invitations\/[^/]+\/handled$/.test(path)) {
    handled.add(path.split("/")[3]);
    return { status: 200, data: { ok: true } };
  }
  return { status: 200, data: { ok: true, processed: {}, messageId: "mock-msg" } };
}
