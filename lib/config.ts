// Central, call-time config. Precedence for every setting: saved in the app (Settings page,
// stored in the database) > environment variable > built-in default.

type Ov = Record<string, unknown>;
type G = typeof globalThis & { __carrotOv?: Ov };

/** Called by lib/settings.ts after loading the saved settings from the database. */
export function setOverrides(o: Ov) {
  (globalThis as G).__carrotOv = o;
}
const ov = (): Ov => (globalThis as G).__carrotOv || {};
const has = (k: string) => Object.prototype.hasOwnProperty.call(ov(), k);

function str(k: string, env: string | undefined, fallback = ""): string {
  if (has(k) && typeof ov()[k] === "string") return ov()[k] as string; // "" is a valid saved value (= off)
  return env ?? fallback;
}
function int(k: string, envName: string, fallback: number, allowZero = false): number {
  const min = allowZero ? 0 : 1;
  const saved = ov()[k];
  if (typeof saved === "number" && Number.isFinite(saved) && saved >= min) return Math.floor(saved);
  const raw = process.env[envName];
  const v = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(v) && v >= min ? Math.floor(v) : fallback;
}
function bool(k: string, envName: string, fallback: boolean): boolean {
  const saved = ov()[k];
  if (typeof saved === "boolean") return saved;
  const raw = process.env[envName];
  return raw === undefined || raw === "" ? fallback : raw === "1" || raw.toLowerCase() === "true";
}

export function cfg() {
  const modeRaw = str("emailMode", process.env.EMAIL_MODE || "live").toLowerCase();
  const demoSaved = ov()["demoMode"];
  const appBaseUrl = (process.env.APP_BASE_URL || "http://localhost:3800").replace(/\/$/, "");
  return {
    databaseUrl: process.env.DATABASE_URL || "",
    // Email goes out and comes back through the manager's own Google (Gmail) account via OAuth.
    senderName: str("senderName", process.env.SENDER_NAME, "GlowLeaf").trim() || "GlowLeaf",
    google: {
      clientId: str("googleClientId", process.env.GOOGLE_CLIENT_ID).trim(),
      clientSecret: str("googleClientSecret", process.env.GOOGLE_CLIENT_SECRET).trim(),
      redirectUri: `${appBaseUrl}/api/google/callback`,
      // overridable so the whole flow can be tested against a fake Google
      authUrl: process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
      revokeUrl: process.env.GOOGLE_REVOKE_URL || "https://oauth2.googleapis.com/revoke",
      apiBase: (process.env.GOOGLE_API_BASE || "https://gmail.googleapis.com").replace(/\/$/, ""),
    },
    appSecret: process.env.APP_SECRET || "",
    cronSecret: process.env.CRON_SECRET || "",
    devRedirectTo: str("devRedirectTo", process.env.DEV_REDIRECT_TO).trim().toLowerCase() || null,
    emailMode: (modeRaw === "dry" ? "dry" : "live") as "live" | "dry",
    openrouterKey: str("openrouterKey", process.env.OPENROUTER_API_KEY),
    llmModel: str("llmModel", process.env.LLM_MODEL, "google/gemini-2.5-flash") || "google/gemini-2.5-flash",
    demoMode: typeof demoSaved === "boolean" ? demoSaved : process.env.DEMO_MODE === "1",
    appBaseUrl,
    timers: {
      reminderSeconds: int("reminderSeconds", "REMINDER_WAIT_SECONDS", 2400), // opener -> single reminder
      finalSeconds: int("finalSeconds", "FINAL_WAIT_SECONDS", 5400), // from upload: silent creators become NO_RESPONSE
      deadlineSeconds: int("deadlineSeconds", "RUN_DEADLINE_SECONDS", 6300), // from upload: hard force-resolve (105 min)
    },
    // terms printed in the PDF agreement that goes with each offer
    contract: {
      paymentDays: int("paymentDays", "PAYMENT_DAYS", 15),
      advancePercent: Math.min(100, int("advancePercent", "ADVANCE_PERCENT", 0, true)),
      liveDays: int("liveDays", "LIVE_DAYS", 30),
    },
    aiCopy: bool("aiCopy", "AI_COPY", true),
    evalSensitivity: ((): "off" | "balanced" | "strict" => {
      const v = str("evalSensitivity", process.env.EVAL_SENSITIVITY, "strict").toLowerCase();
      return v === "off" || v === "balanced" ? v : "strict";
    })(),
    maxFileBytes: 8 * 1024 * 1024,
    maxRows: 500,
  };
}

export const INVITE_RE = /\[(INV-[A-Za-z0-9_-]+)\]/i;

/** Where each setting's current value comes from (for the Settings page). */
export function settingSource(key: string, envName: string | null): "saved" | "env" | "default" {
  if (has(key)) return "saved";
  if (envName && process.env[envName]) return "env";
  return "default";
}
export const savedKeys = () => Object.keys(ov());
