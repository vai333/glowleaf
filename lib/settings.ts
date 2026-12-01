// Editable settings, stored in the database (kv key "settings") so they can be changed from the
// Settings page even on Vercel, where environment variables are read-only at runtime.

import { cfg, setOverrides, settingSource } from "./config.ts";
import { kvGet, kvSet } from "./db.ts";
import { peekAccountEmail } from "./google/oauth.ts";

type G = typeof globalThis & { __carrotOvAt?: number };
const TTL_MS = 3000;

export async function ensureSettings(force = false): Promise<void> {
  const g = globalThis as G;
  if (!force && g.__carrotOvAt && Date.now() - g.__carrotOvAt < TTL_MS) return;
  try {
    const raw = await kvGet("settings");
    setOverrides(raw ? JSON.parse(raw) : {});
    (globalThis as { __glAccount?: string | null }).__glAccount = await peekAccountEmail();
  } catch {
    // keep whatever we had; never let a settings read break sending or receiving
  }
  g.__carrotOvAt = Date.now();
}

const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/;

export type SecretKey = "googleClientSecret" | "openrouterKey";
const SECRETS: SecretKey[] = ["googleClientSecret", "openrouterKey"];
const ENV_NAMES: Record<string, string | null> = {
  senderName: "SENDER_NAME",
  googleClientId: "GOOGLE_CLIENT_ID",
  emailMode: "EMAIL_MODE",
  devRedirectTo: "DEV_REDIRECT_TO",
  reminderSeconds: "REMINDER_WAIT_SECONDS",
  finalSeconds: "FINAL_WAIT_SECONDS",
  deadlineSeconds: "RUN_DEADLINE_SECONDS",
  llmModel: "LLM_MODEL",
  demoMode: "DEMO_MODE",
  paymentDays: "PAYMENT_DAYS",
  advancePercent: "ADVANCE_PERCENT",
  liveDays: "LIVE_DAYS",
  aiCopy: "AI_COPY",
  evalSensitivity: "EVAL_SENSITIVITY",
  googleClientSecret: "GOOGLE_CLIENT_SECRET",
  openrouterKey: "OPENROUTER_API_KEY",
};

export async function getSettingsView() {
  await ensureSettings(true);
  const c = cfg();
  const sources: Record<string, "saved" | "env" | "default"> = {};
  for (const k of Object.keys(ENV_NAMES)) sources[k] = settingSource(k, ENV_NAMES[k]);
  const sec = (k: SecretKey, v: string) => ({ set: !!v, source: v ? (sources[k] === "saved" ? "saved" : "env") : "none" }) as const;
  return {
    values: {
      senderName: c.senderName,
      googleClientId: c.google.clientId,
      emailMode: c.emailMode,
      devRedirectTo: c.devRedirectTo ?? "",
      reminderSeconds: c.timers.reminderSeconds,
      finalSeconds: c.timers.finalSeconds,
      deadlineSeconds: c.timers.deadlineSeconds,
      llmModel: c.llmModel,
      demoMode: c.demoMode,
      paymentDays: c.contract.paymentDays,
      advancePercent: c.contract.advancePercent,
      liveDays: c.contract.liveDays,
      aiCopy: c.aiCopy,
      evalSensitivity: c.evalSensitivity,
    },
    sources,
    secrets: {
      googleClientSecret: sec("googleClientSecret", c.google.clientSecret),
      openrouterKey: sec("openrouterKey", c.openrouterKey),
    },
  };
}

/**
 * Patch semantics: a value sets it; `null` removes the saved value (back to env/default);
 * "" is a real value for devRedirectTo / inboundDomain (= off). Nothing is saved if anything is invalid.
 */
export async function updateSettings(patch: Record<string, unknown>): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  await ensureSettings(true);
  const raw = await kvGet("settings");
  const saved: Record<string, unknown> = raw ? JSON.parse(raw) : {};
  const next = { ...saved };
  const errors: Record<string, string> = {};

  for (const [k, v] of Object.entries(patch)) {
    if (!(k in ENV_NAMES)) {
      errors[k] = "Unknown setting.";
      continue;
    }
    if (v === null) {
      delete next[k];
      continue;
    }
    switch (k) {
      case "senderName": {
        const t = String(v).trim();
        if (!t || t.length > 60 || /[<>@\r\n"]/.test(t)) errors[k] = "Use a short name, like GlowLeaf (no < > @ or quotes).";
        else next[k] = t;
        break;
      }
      case "googleClientId": {
        const t = String(v).trim();
        if (t && (t.length < 20 || t.length > 250 || /\s/.test(t))) errors[k] = "That doesn't look like a Google client ID (it ends in .apps.googleusercontent.com).";
        else next[k] = t;
        break;
      }
      case "emailMode":
        if (v !== "live" && v !== "dry") errors[k] = "Choose live or dry-run.";
        else next[k] = v;
        break;
      case "devRedirectTo": {
        const s = String(v).trim().toLowerCase();
        if (s && !EMAIL.test(s)) errors[k] = "That isn't a valid email address.";
        else next[k] = s; // "" = test inbox off
        break;
      }
      case "reminderSeconds":
      case "finalSeconds":
      case "deadlineSeconds": {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 5 || n > 86400) errors[k] = "Use between 5 seconds and 24 hours.";
        else next[k] = Math.round(n);
        break;
      }
      case "llmModel": {
        const s = String(v).trim();
        if (!s || s.length > 100 || /\s/.test(s)) errors[k] = "Use a model id like google/gemini-2.5-flash.";
        else next[k] = s;
        break;
      }
      case "evalSensitivity":
        if (v !== "off" && v !== "balanced" && v !== "strict") errors[k] = "Choose strict, balanced or off.";
        else next[k] = v;
        break;
      case "demoMode":
      case "aiCopy":
        if (typeof v !== "boolean") errors[k] = "Must be on or off.";
        else next[k] = v;
        break;
      case "paymentDays":
      case "advancePercent":
      case "liveDays": {
        const n = Number(v);
        const [lo, hi, what] = k === "paymentDays" ? [1, 120, "days"] : k === "liveDays" ? [1, 365, "days"] : [0, 100, "percent"];
        if (!Number.isInteger(n) || n < lo || n > hi) errors[k] = `Use a whole number of ${what} between ${lo} and ${hi}.`;
        else next[k] = n;
        break;
      }
      default: {
        // secrets (write-only)
        const s = String(v).trim();
        if (s.length < 8 || s.length > 300 || /\s/.test(s)) errors[k] = "That doesn't look like a valid key.";
        else next[k] = s;
      }
    }
  }

  // timers must be in order, using the merged values
  const merged = {
    reminder: Number(next.reminderSeconds ?? cfg().timers.reminderSeconds),
    final: Number(next.finalSeconds ?? cfg().timers.finalSeconds),
    deadline: Number(next.deadlineSeconds ?? cfg().timers.deadlineSeconds),
  };
  if ("reminderSeconds" in patch || "finalSeconds" in patch || "deadlineSeconds" in patch) {
    if (!errors.reminderSeconds && !errors.finalSeconds && merged.reminder >= merged.final) errors.reminderSeconds = "The reminder must come before the no-response time.";
    if (!errors.finalSeconds && !errors.deadlineSeconds && merged.final >= merged.deadline) errors.finalSeconds = "The no-response time must come before the hard deadline.";
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  await kvSet("settings", JSON.stringify(next));
  await ensureSettings(true);
  return { ok: true };
}

export const SECRET_KEYS = SECRETS;
