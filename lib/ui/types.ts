// Types mirror docs/API.md exactly. `escalationHandled` is an optional UI-requested addition.

export type InvStatus = "QUEUED" | "AWAITING" | "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";
export type InvStage = "OFFER_SENT" | "REMINDER_SENT" | "CLARIFICATION_ASKED" | "COUNTER_SENT" | "CONFIRM_ASKED";
export type RunStatus = "ACTIVE" | "COMPLETE" | "REJECTED";

/** Evaluation engine: how worried GlowLeaf is about a creator's reply. */
export type WatchLevel = "info" | "doubt" | "concern" | "alarm";
export type WatchSignal = { code: string; level: WatchLevel; label: string; quote: string };
export type Evaluation = { level: WatchLevel; signals: WatchSignal[] };
/** escalated=true: GlowLeaf held the conversation and emailed the manager. false: only noted. */
export type Watch = Evaluation & { escalated: boolean };
export type EvalSensitivity = "off" | "balanced" | "strict";

export type Counts = {
  CONFIRMED: number;
  DECLINED: number;
  NO_RESPONSE: number;
  ESCALATED: number;
  IN_PROGRESS: number;
};

export type GoogleStatus = {
  configured: boolean; // client ID + secret saved
  connected: boolean; // a Google account is signed in
  email: string | null;
  connectedAt: string | null;
  problem: string | null; // plain words, e.g. "Google sign-in expired..."
  redirectUri: string; // what to register in Google Cloud
};

export type AppStatus = {
  demoMode: boolean;
  emailMode: "live" | "dry";
  google: GoogleStatus;
  llm: "openrouter" | "fallback";
  devRedirect: string | null;
  lastTickAt: string | null;
  serverTime: string;
  timers: { reminderSeconds: number; finalSeconds: number; deadlineSeconds: number };
};

export type RunSummary = {
  id: string;
  campaign: string;
  fileName: string;
  status: RunStatus;
  uploadedAt: string;
  deadlineAt: string;
  total: number;
  counts: Counts;
};

export type Invitation = {
  id: string;
  inviteCode: string;
  creatorName: string;
  creatorEmail: string;
  niche: string;
  product: string;
  deliverable: string;
  postDeadline: string;
  status: InvStatus;
  stage: InvStage | null;
  standardFee: number;
  maxFee: number;
  currentFee: number;
  agreedFee: number | null;
  optedOut: boolean;
  nextAction: { text: string; at: string } | null;
  escalationReason: string | null;
  escalationQuote: string | null;
  escalationHandled?: boolean;
  lastActivityAt: string | null;
  /** One plain sentence: what happened and why. */
  reason?: string | null;
  /** An email could not be sent, in plain words, with how to fix it. */
  deliveryProblem?: string | null;
  /** What the evaluation engine noticed in the creator's replies (null = nothing). */
  watch?: Watch | null;
};

export type Unmatched = {
  id: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
};

export type RunDetail = {
  run: {
    id: string;
    campaign: string;
    fileName: string;
    status: RunStatus;
    managerEmails: string[];
    uploadedAt: string;
    deadlineAt: string;
    completedAt: string | null;
    summarySentAt: string | null;
    summaries: { managerEmail: string; sentAt: string }[];
  };
  counts: Counts;
  committed: number;
  nextCheckAt: string | null;
  invitations: Invitation[];
  unmatched: Unmatched[];
  deliveryProblems?: { inviteCode: string; creatorName: string; text: string }[];
};

export type Message = {
  id: string;
  direction: "in" | "out";
  kind: string;
  subject: string;
  body: string;
  at: string;
  sendState: "queued" | "sent" | "failed" | null;
  matchedBy: string | null;
  flags: string[];
  sendProblem?: string | null;
  /** The designed HTML version exists (preview at /api/messages/:id/preview). */
  hasHtml?: boolean;
  /** A PDF agreement was attached (download at /api/messages/:id/pdf). */
  attachment?: "OFFER" | "CONFIRMED" | null;
};

export type Decision = {
  id: string;
  messageId: string;
  intent: string;
  amount: number | null;
  rule: string;
  capCheck: { ask: number | null; standard: number; max: number; ok: boolean } | null;
  decidedBy: "rules";
  classifiedBy: "ai" | "keywords";
  at: string;
  /** What the evaluation engine noticed in the reply this decision is about. */
  evaluation?: Evaluation | null;
};

export type InvitationDetail = {
  invitation: Invitation & {
    campaign: string;
    managerEmail: string;
    replyAddress?: string | null;
    /** The manager may write to this creator from the drawer. */
    canWrite?: boolean;
    /** Plain reason the composer is unavailable (e.g. the creator opted out). */
    writeBlockedReason?: string | null;
    /** What the creator asked for, shown above the composer. */
    replyContext?: { request: string | null; reason: string | null };
  };
  messages: Message[];
  decisions: Decision[];
};

export type UploadError = {
  code: string;
  sheet: string | null;
  row: number | null;
  field: string | null;
  message: string;
  table?: "creators" | "invitations" | null;
  /** e.g. Invitations list, row 4, "Creator" */
  where?: string;
  /** Why GlowLeaf needs this fixed, in simple words. */
  why?: string;
  /** Exactly what to do. */
  fix?: string;
};

export type DraftRow = { row: number | null; cells: string[] };
export type DraftTable = { headers: string[]; rows: DraftRow[]; found: boolean };
export type Draft = { creators: DraftTable; invitations: DraftTable };
export type TableKey = "creators" | "invitations";

/** How the manager's email should respond (steers the AI draft). */
export type Stance = "agree" | "decline" | "ask" | "custom";
export type DraftResponse = {
  ok?: boolean;
  subject?: string;
  body?: string;
  /** "ai" = written by the AI, "template" = a starter draft (no AI key set). */
  by?: "ai" | "template";
  error?: string;
  message?: string;
};
export type SendResponse = {
  ok?: boolean;
  messageId?: string;
  /** Present on 409: the draft promises more than the approved maximum. */
  warning?: "above_cap";
  message?: string;
  maxFee?: number;
  amounts?: number[];
  error?: string;
};
