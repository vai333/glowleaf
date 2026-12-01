"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { request } from "@/lib/ui/api";
import { Alert, CheckCircle } from "./Icons";
import { GoogleCard } from "./GoogleCard";
import type { EvalSensitivity } from "@/lib/ui/types";

type Source = "saved" | "env" | "default";
type SecretKey = "googleClientSecret" | "openrouterKey";
type SettingsData = {
  values: {
    senderName: string;
    emailMode: "live" | "dry";
    devRedirectTo: string;
    googleClientId: string;
    reminderSeconds: number;
    finalSeconds: number;
    deadlineSeconds: number;
    llmModel: string;
    demoMode: boolean;
    // contract terms + AI email writer (optional so the form still renders against an older backend)
    paymentDays?: number;
    advancePercent?: number;
    liveDays?: number;
    aiCopy?: boolean;
    // evaluation engine
    evalSensitivity?: EvalSensitivity;
  };
  sources: Record<string, Source>;
  secrets: Record<SecretKey, { set: boolean; source: "saved" | "env" | "none" }>;
};

const EVAL_OPTIONS: Array<{ value: EvalSensitivity; label: string; text: string; recommended?: boolean }> = [
  {
    value: "strict",
    label: "Strict",
    recommended: true,
    text: 'Any hint of doubt, worry or trouble in a reply (for example "I guess", "not sure", a complaint, a payment worry) stops the automation and emails you.',
  },
  { value: "balanced", label: "Balanced", text: "Only clear worries and complaints stop the automation. Mild hesitation is noted on the dashboard." },
  { value: "off", label: "Off", text: "Only serious trouble (threats, anger, legal language) stops the automation." },
];

type TermKey = "paymentDays" | "advancePercent" | "liveDays";
type Terms = Record<TermKey, string>;
const TERM_DEFAULTS: Record<TermKey, number> = { paymentDays: 15, advancePercent: 0, liveDays: 30 };
const termsOf = (v: SettingsData["values"]): Terms => ({
  paymentDays: String(v.paymentDays ?? TERM_DEFAULTS.paymentDays),
  advancePercent: String(v.advancePercent ?? TERM_DEFAULTS.advancePercent),
  liveDays: String(v.liveDays ?? TERM_DEFAULTS.liveDays),
});

type Unit = "sec" | "min";
type Timer = { n: string; unit: Unit };
const toTimer = (s: number): Timer => (s % 60 === 0 ? { n: String(s / 60), unit: "min" } : { n: String(s), unit: "sec" });
const toSeconds = (t: Timer) => Math.round(Number(t.n) * (t.unit === "min" ? 60 : 1));

const fetcher = async (url: string) => {
  const r = await request<SettingsData>(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.data;
};

function Tag({ source, set }: { source?: Source; set?: boolean }) {
  if (source === "saved") return <span className="tag saved">Saved in app</span>;
  if (source === "env") return <span className="tag">From server settings</span>;
  return <span className="tag">{set === false ? "Not set" : "Default"}</span>;
}

export function SettingsForm() {
  const { data, error, mutate } = useSWR<SettingsData>("/api/settings", fetcher, { revalidateOnFocus: false });
  const [d, setD] = useState<SettingsData["values"] | null>(null);
  const [timers, setTimers] = useState<{ reminder: Timer; final: Timer; deadline: Timer } | null>(null);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [secrets, setSecrets] = useState<Record<SecretKey, string>>({ googleClientSecret: "", openrouterKey: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data && !d) {
      setD(data.values);
      setTimers({ reminder: toTimer(data.values.reminderSeconds), final: toTimer(data.values.finalSeconds), deadline: toTimer(data.values.deadlineSeconds) });
      setTerms(termsOf(data.values));
    }
  }, [data, d]);

  const patch = useMemo(() => {
    if (!data || !d || !timers || !terms) return {} as Record<string, unknown>;
    const p: Record<string, unknown> = {};
    const v = data.values;
    if (d.senderName.trim() !== v.senderName) p.senderName = d.senderName.trim();
    if (d.emailMode !== v.emailMode) p.emailMode = d.emailMode;
    if (d.devRedirectTo.trim().toLowerCase() !== v.devRedirectTo) p.devRedirectTo = d.devRedirectTo.trim();
    if (toSeconds(timers.reminder) !== v.reminderSeconds) p.reminderSeconds = toSeconds(timers.reminder);
    if (toSeconds(timers.final) !== v.finalSeconds) p.finalSeconds = toSeconds(timers.final);
    if (toSeconds(timers.deadline) !== v.deadlineSeconds) p.deadlineSeconds = toSeconds(timers.deadline);
    if (d.llmModel.trim() !== v.llmModel) p.llmModel = d.llmModel.trim();
    if (d.demoMode !== v.demoMode) p.demoMode = d.demoMode;
    for (const k of Object.keys(TERM_DEFAULTS) as TermKey[]) {
      const was = v[k] ?? TERM_DEFAULTS[k];
      const txt = terms[k].trim();
      const n = Number(txt);
      if (txt === "" || !Number.isFinite(n) || Math.round(n) !== was) p[k] = txt === "" || !Number.isFinite(n) ? txt : Math.round(n);
    }
    if ((d.aiCopy ?? true) !== (v.aiCopy ?? true)) p.aiCopy = d.aiCopy ?? true;
    if ((d.evalSensitivity ?? "strict") !== (v.evalSensitivity ?? "strict")) p.evalSensitivity = d.evalSensitivity ?? "strict";
    // the Google client ID/secret are saved from their own card, not the bottom bar
    if (secrets.openrouterKey.trim()) p.openrouterKey = secrets.openrouterKey.trim();
    return p;
  }, [data, d, timers, terms, secrets]);
  const dirty = Object.keys(patch).length > 0;
  const googleDirty = !!data && !!d && (d.googleClientId.trim() !== data.values.googleClientId || !!secrets.googleClientSecret.trim());
  const showBar = dirty || busy || !!note;

  // a success message fades after a few seconds; errors stay until the next action
  useEffect(() => {
    if (!note?.ok) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  async function put(body: Record<string, unknown>, okText: string) {
    setBusy(true);
    setNote(null);
    setErrors({});
    const r = await request<{ ok?: boolean; errors?: Record<string, string>; error?: string } & Partial<SettingsData>>("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (r.ok && r.data?.ok) {
      const fresh = r.data as SettingsData;
      await mutate(fresh, { revalidate: false });
      setD(fresh.values);
      setTimers({ reminder: toTimer(fresh.values.reminderSeconds), final: toTimer(fresh.values.finalSeconds), deadline: toTimer(fresh.values.deadlineSeconds) });
      setTerms(termsOf(fresh.values));
      setSecrets({ googleClientSecret: "", openrouterKey: "" });
      setNote({ ok: true, text: okText });
    } else if (r.status === 422 && r.data?.errors) {
      setErrors(r.data.errors);
      setNote({ ok: false, text: "Nothing was saved. Please fix the highlighted fields." });
    } else {
      setNote({ ok: false, text: r.data?.error ?? `Couldn't save (error ${r.status}). Nothing was changed.` });
    }
  }

  function discard() {
    if (!data) return;
    setD(data.values);
    setTimers({ reminder: toTimer(data.values.reminderSeconds), final: toTimer(data.values.finalSeconds), deadline: toTimer(data.values.deadlineSeconds) });
    setTerms(termsOf(data.values));
    setSecrets({ googleClientSecret: "", openrouterKey: "" });
    setErrors({});
    setNote(null);
  }

  if (error && !data) {
    return (
      <div className="banner warn" style={{ marginTop: 24 }} role="alert">
        <Alert size={18} />
        <div>Can't load the settings right now. Reload the page to try again.</div>
      </div>
    );
  }
  if (!data || !d || !timers || !terms) return <p className="muted" style={{ marginTop: 24 }}>Loading settings…</p>;

  const src = data.sources;
  const reset = (k: string) => put({ [k]: null }, "Reset to the default.");

  const Reset = ({ k }: { k: string }) =>
    src[k] === "saved" ? (
      <button type="button" className="linkbtn" onClick={() => reset(k)} disabled={busy}>
        Reset to default
      </button>
    ) : null;

  const timer = (key: "reminder" | "final" | "deadline", label: string, hint: string, srcKey: string, errKey: string) => (
    <div className="f">
      <div className="top">
        <label htmlFor={`t-${key}`}>{label}</label>
        <Tag source={src[srcKey]} />
      </div>
      <div className="row2">
        <input
          id={`t-${key}`}
          className={`input${errors[errKey] ? " bad" : ""}`}
          type="number"
          min={0}
          step="any"
          value={timers[key].n}
          onChange={(e) => setTimers({ ...timers, [key]: { ...timers[key], n: e.target.value } })}
        />
        <select
          className="input"
          aria-label={`${label} unit`}
          value={timers[key].unit}
          onChange={(e) => setTimers({ ...timers, [key]: { ...timers[key], unit: e.target.value as Unit } })}
        >
          <option value="min">minutes</option>
          <option value="sec">seconds</option>
        </select>
      </div>
      <div className="hint">{hint}</div>
      {errors[errKey] && <div className="err">{errors[errKey]}</div>}
      <Reset k={srcKey} />
    </div>
  );

  const term = (k: TermKey, label: string, hint: string, unit: string, max: number) => (
    <div className="f">
      <div className="top">
        <label htmlFor={`c-${k}`}>{label}</label>
        <Tag source={src[k]} />
      </div>
      <div className="row2">
        <input
          id={`c-${k}`}
          className={`input${errors[k] ? " bad" : ""}`}
          type="number"
          inputMode="numeric"
          min={k === "advancePercent" ? 0 : 1}
          max={max}
          step={1}
          value={terms[k]}
          onChange={(e) => setTerms({ ...terms, [k]: e.target.value })}
        />
        <span className="unit" aria-hidden="true">{unit}</span>
      </div>
      <div className="hint">{hint}</div>
      {errors[k] && <div className="err">{errors[k]}</div>}
      <Reset k={k} />
    </div>
  );

  const secret = (k: SecretKey, label: string, hint: string, placeholder: string) => {
    const s = data.secrets[k];
    return (
      <div className="f">
        <div className="top">
          <label htmlFor={`s-${k}`}>{label}</label>
          <span className={`tag${s.source === "saved" ? " saved" : ""}`}>{s.set ? (s.source === "saved" ? "Key saved in app" : "Key set in server settings") : "Not set"}</span>
        </div>
        <input
          id={`s-${k}`}
          className={`input${errors[k] ? " bad" : ""}`}
          type="password"
          autoComplete="off"
          placeholder={s.set ? "••••••••  (type to replace)" : placeholder}
          value={secrets[k]}
          onChange={(e) => setSecrets({ ...secrets, [k]: e.target.value })}
        />
        <div className="hint">{hint} Keys are write-only: they are never shown again.</div>
        {errors[k] && <div className="err">{errors[k]}</div>}
        {s.source === "saved" && (
          <button type="button" className="linkbtn" onClick={() => put({ [k]: null }, "Saved key removed.")} disabled={busy}>
            Remove the saved key
          </button>
        )}
      </div>
    );
  };

  return (
    <form
      className={`sform${showBar ? " withbar" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) put(patch, "Saved. New emails and new runs use this right away.");
      }}
      aria-label="Editable settings"
      noValidate
    >
      <section className="card solid">
        <h3>Email through your Google account</h3>
        <p className="sub">GlowLeaf sends creator emails from your Gmail and reads their replies there. No other email service is needed.</p>
        <GoogleCard
          clientId={d.googleClientId}
          onClientId={(v) => setD({ ...d, googleClientId: v })}
          secretValue={secrets.googleClientSecret}
          onSecret={(v) => setSecrets({ ...secrets, googleClientSecret: v })}
          secretSet={data.secrets.googleClientSecret?.set ?? false}
          secretSaved={data.secrets.googleClientSecret?.source === "saved"}
          clientIdError={errors.googleClientId}
          secretError={errors.googleClientSecret}
          busy={busy}
          canSaveDetails={googleDirty && !!d.googleClientId.trim()}
          saveDetails={async () => {
            const body: Record<string, unknown> = { googleClientId: d.googleClientId.trim() };
            if (secrets.googleClientSecret.trim()) body.googleClientSecret = secrets.googleClientSecret.trim();
            await put(body, "Google details saved.");
            globalMutate("/api/status");
          }}
        />
        <div className="gsend">
          <div className="f">
            <div className="top">
              <label htmlFor="senderName">Sender name</label>
              <Tag source={src.senderName} />
            </div>
            <input id="senderName" className={`input${errors.senderName ? " bad" : ""}`} value={d.senderName} onChange={(e) => setD({ ...d, senderName: e.target.value })} placeholder="GlowLeaf" />
            <div className="hint">The name creators see on your emails. The address is your connected Gmail.</div>
            {errors.senderName && <div className="err">{errors.senderName}</div>}
            <Reset k="senderName" />
          </div>
          <div className="f">
            <div className="top">
              <label htmlFor="emailMode">Email mode</label>
              <Tag source={src.emailMode} />
            </div>
            <select id="emailMode" className="input" value={d.emailMode} onChange={(e) => setD({ ...d, emailMode: e.target.value as "live" | "dry" })}>
              <option value="live">Live: really send emails</option>
              <option value="dry">Dry run: record emails but send nothing</option>
            </select>
            {errors.emailMode && <div className="err">{errors.emailMode}</div>}
            <Reset k="emailMode" />
          </div>
          <div className="f">
            <div className="top">
              <label htmlFor="devRedirectTo">Test inbox (safe mode)</label>
              <Tag source={src.devRedirectTo} />
            </div>
            <input id="devRedirectTo" className={`input${errors.devRedirectTo ? " bad" : ""}`} type="email" value={d.devRedirectTo} onChange={(e) => setD({ ...d, devRedirectTo: e.target.value })} placeholder="you@example.com (leave empty to email real creators)" />
            <div className="hint">When set, every email, to creators and to the manager, goes to this one inbox instead, with a note saying who it would have gone to.</div>
            {errors.devRedirectTo && <div className="err">{errors.devRedirectTo}</div>}
            <Reset k="devRedirectTo" />
          </div>
        </div>
      </section>

      <section className="card solid">
        <h3>Timing</h3>
        <p className="sub">Applies to runs you upload from now on.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="pill"
            onClick={() => setTimers({ reminder: { n: "15", unit: "sec" }, final: { n: "40", unit: "sec" }, deadline: { n: "70", unit: "sec" } })}
          >
            Demo speed (15 s / 40 s / 70 s)
          </button>
          <button
            type="button"
            className="pill"
            onClick={() => setTimers({ reminder: { n: "40", unit: "min" }, final: { n: "90", unit: "min" }, deadline: { n: "105", unit: "min" } })}
          >
            Production (40 / 90 / 105 min)
          </button>
        </div>
        <div className="three">
          {timer("reminder", "Send the one reminder after", "A silent creator gets exactly one reminder.", "reminderSeconds", "reminderSeconds")}
          {timer("final", "Mark no response at", "Still silent after the reminder: no response, no more contact.", "finalSeconds", "finalSeconds")}
          {timer("deadline", "Hard deadline", "Everything still open is closed here, then the summary is sent.", "deadlineSeconds", "deadlineSeconds")}
        </div>
      </section>

      <section className="card solid">
        <h3>Contract &amp; payment</h3>
        <p className="sub">These terms appear in the PDF agreement attached to each offer.</p>
        <div className="three">
          {term("paymentDays", "Pay creators within", "Days after the post goes live (and an invoice is received).", "days", 120)}
          {term("advancePercent", "Advance paid on confirmation", "Share of the fee paid up front. 0 means everything is paid after posting.", "%", 100)}
          {term("liveDays", "Post must stay live for", "How long the creator keeps the post up after publishing.", "days", 365)}
        </div>
      </section>

      <section className="card solid">
        <h3>Reading replies carefully</h3>
        <p className="sub">GlowLeaf reads every reply for doubt or trouble. When it notices something, it stops and emails you instead of carrying on by itself.</p>
        <div className="f">
          <div className="top">
            <span id="eval-label" className="evalq">How sensitive should it be?</span>
            <Tag source={src.evalSensitivity} />
          </div>
          <div className="evalopts" role="radiogroup" aria-labelledby="eval-label">
            {EVAL_OPTIONS.map((o) => {
              const on = (d.evalSensitivity ?? "strict") === o.value;
              return (
                <label key={o.value} className={`evalopt${on ? " on" : ""}`}>
                  <input type="radio" name="evalSensitivity" value={o.value} checked={on} onChange={() => setD({ ...d, evalSensitivity: o.value })} />
                  <span>
                    <b>
                      {o.label}
                      {o.recommended ? " (recommended)" : ""}
                    </b>
                    <small>{o.text}</small>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="hint">Mentions of other offers and follower counts are only noted, never stopped: GlowLeaf still holds its price.</div>
          {errors.evalSensitivity && <div className="err">{errors.evalSensitivity}</div>}
          <Reset k="evalSensitivity" />
        </div>
      </section>

      <section className="card solid">
        <h3>AI helpers</h3>
        <p className="sub">The AI only turns a creator's words into data and polishes the intro line of emails. Fees and next steps are always decided by fixed rules.</p>
        <div className="f">
          <div className="top">
            <label htmlFor="llmModel">AI model</label>
            <Tag source={src.llmModel} />
          </div>
          <input id="llmModel" className={`input${errors.llmModel ? " bad" : ""}`} value={d.llmModel} onChange={(e) => setD({ ...d, llmModel: e.target.value })} placeholder="google/gemini-2.5-flash" />
          {errors.llmModel && <div className="err">{errors.llmModel}</div>}
          <Reset k="llmModel" />
        </div>
        {secret("openrouterKey", "OpenRouter API key", "Without a key, a built-in keyword reader is used (the same safety rules apply).", "sk-or-…")}
        <div className="f">
          <label className="switch" htmlFor="aiCopy">
            <input id="aiCopy" type="checkbox" checked={d.aiCopy ?? true} onChange={(e) => setD({ ...d, aiCopy: e.target.checked })} />
            Let the AI personalise the intro line of creator emails
          </label>
          <div className="hint">It never writes fees, dates or terms. Without an OpenRouter key, a built-in writer is used instead.</div>
          {errors.aiCopy && <div className="err">{errors.aiCopy}</div>}
          <Reset k="aiCopy" />
        </div>
      </section>

      <section className="card solid">
        <h3>Dashboard</h3>
        <label className="switch" htmlFor="demoMode">
          <input id="demoMode" type="checkbox" checked={d.demoMode} onChange={(e) => setD({ ...d, demoMode: e.target.checked })} />
          Demo mode: refresh the dashboard every 3 seconds
        </label>
        <Reset k="demoMode" />
      </section>

      {showBar && (
      <div className="savebar" role="region" aria-label="Save settings">
        <div className="msg" role="status">
          {note ? (
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              {note.ok ? <CheckCircle size={16} /> : <Alert size={16} />} {note.text}
            </span>
          ) : dirty ? (
            `${Object.keys(patch).length} unsaved ${Object.keys(patch).length === 1 ? "change" : "changes"}`
          ) : (
            "All changes saved."
          )}
        </div>
        <button type="button" className="btn quiet" onClick={discard} disabled={busy || !dirty}>
          Discard
        </button>
        <button type="submit" className="btn primary" disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
      )}
    </form>
  );
}
