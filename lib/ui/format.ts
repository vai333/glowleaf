import type { InvStage, InvStatus, Invitation } from "./types";

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
export const AMBER_AT_MS = 105 * 60 * 1000;

export function rupees(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  return "₹" + new Intl.NumberFormat("en-IN").format(n);
}

const istTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const istDay = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
});

export function timeIST(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "–";
  return istTime.format(d).toLowerCase() + " IST";
}

export function dayTimeIST(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "–";
  return `${istDay.format(d)}, ${istTime.format(d).toLowerCase()}`;
}

export function dateOnly(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00+05:30" : iso);
  if (isNaN(d.getTime())) return iso;
  return istDay.format(d);
}

/** "in 23 min", "in 1h 5m", "due now" */
export function inDuration(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - now;
  if (isNaN(ms)) return "";
  if (ms <= 45_000) return "due now";
  const mins = Math.round(ms / 60_000);
  if (mins < 1) return "in under a minute";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `in ${h}h ${m}m` : `in ${h}h`;
}

export function agoShort(iso: string | null | undefined, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m ago`;
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

export const STATUS_LABEL: Record<InvStatus, string> = {
  QUEUED: "In progress",
  AWAITING: "In progress",
  CONFIRMED: "Confirmed",
  DECLINED: "Declined",
  NO_RESPONSE: "No response",
  ESCALATED: "Escalated",
};

export const STAGE_LABEL: Record<InvStage, string> = {
  OFFER_SENT: "Offer sent",
  REMINDER_SENT: "Reminder sent",
  CLARIFICATION_ASKED: "Clarification asked",
  COUNTER_SENT: "Counter sent (final offer)",
  CONFIRM_ASKED: "Awaiting creator's YES",
};

export function isInProgress(s: InvStatus): boolean {
  return s === "QUEUED" || s === "AWAITING";
}

export function stageLabel(inv: Pick<Invitation, "status" | "stage">): string | null {
  if (!isInProgress(inv.status)) return null;
  if (inv.status === "QUEUED") return "Offer queued";
  return inv.stage ? STAGE_LABEL[inv.stage] : "Awaiting reply";
}

export function kindLabel(kind: string): string {
  if (/^MANAGER/i.test(kind)) return "Your email";
  const map: Record<string, string> = {
    OPENER: "Offer",
    REMINDER: "Reminder",
    CLARIFICATION: "Clarification",
    CLARIFY: "Clarification",
    COUNTER: "Final offer",
    ACCEPT_ACK: "Fee confirmation request",
    CONFIRM: "Confirmation",
    DECLINE_ACK: "Polite decline",
    DECLINE: "Polite decline",
    HOLD: "Holding note",
    REPLY: "Creator reply",
    ESCALATION: "Escalation",
  };
  return map[kind] ?? kind.charAt(0) + kind.slice(1).toLowerCase().replace(/_/g, " ");
}

export function intentLabel(intent: string): string {
  return intent.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}


import type { WatchLevel } from "./types";
export const WATCH_LEVEL_LABEL: Record<WatchLevel, string> = { info: "Note", doubt: "Doubt", concern: "Worry", alarm: "Serious" };
/** info is neutral; everything else is amber. */
export const watchTone = (l: WatchLevel): "info" | "warn" => (l === "info" ? "info" : "warn");
