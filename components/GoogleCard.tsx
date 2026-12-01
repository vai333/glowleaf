"use client";

import { useState } from "react";
import { mutate as globalMutate } from "swr";
import { postJson, useStatus } from "@/lib/ui/api";
import { Alert, CheckCircle } from "./Icons";

type Props = {
  clientId: string;
  onClientId: (v: string) => void;
  secretValue: string;
  onSecret: (v: string) => void;
  secretSet: boolean;
  secretSaved: boolean;
  clientIdError?: string;
  secretError?: string;
  saveDetails: () => void;
  busy: boolean;
  canSaveDetails: boolean;
};

function when(iso: string | null) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)) + " IST";
  } catch {
    return "";
  }
}

export function GoogleCard(p: Props) {
  const { data: st, mutate } = useStatus();
  const g = st?.google;
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState(false);

  if (!g) return <p className="muted">Checking your Google connection…</p>;

  async function copyUri() {
    try {
      await navigator.clipboard.writeText(g!.redirectUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }
  async function testEmail() {
    setWorking(true);
    setResult(null);
    const r = await postJson<{ ok: boolean; message: string }>("/api/google/test-email");
    setWorking(false);
    setResult({ ok: !!r.data?.ok, text: r.data?.message ?? `The test didn't go through (error ${r.status}).` });
  }
  async function disconnect() {
    if (!window.confirm(`Disconnect ${g!.email ?? "Google"}? GlowLeaf will stop sending and reading email until you connect again.`)) return;
    setWorking(true);
    setResult(null);
    const r = await postJson<{ ok: boolean }>("/api/google/disconnect");
    setWorking(false);
    setResult({ ok: !!r.data?.ok, text: r.data?.ok ? "Disconnected." : "Couldn't disconnect. Please try again." });
    await mutate();
    globalMutate("/api/settings");
  }

  const state: "none" | "ready" | "connected" | "problem" = g.problem ? "problem" : g.connected ? "connected" : g.configured ? "ready" : "none";

  const redirect = (
    <div className="gredirect">
      <span className="k">Redirect URI</span>
      <code>{g.redirectUri}</code>
      <button type="button" className="btn small quiet" onClick={copyUri} aria-label="Copy the redirect URI">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );

  const fields = (
    <div className="gfields">
      <div className="f">
        <div className="top">
          <label htmlFor="googleClientId">Client ID</label>
        </div>
        <input
          id="googleClientId"
          className={`input${p.clientIdError ? " bad" : ""}`}
          value={p.clientId}
          autoComplete="off"
          onChange={(e) => p.onClientId(e.target.value)}
          placeholder="1234567890-abc….apps.googleusercontent.com"
        />
        {p.clientIdError && <div className="err">{p.clientIdError}</div>}
      </div>
      <div className="f">
        <div className="top">
          <label htmlFor="googleClientSecret">Client secret</label>
          <span className={`tag${p.secretSaved ? " saved" : ""}`}>{p.secretSet ? (p.secretSaved ? "Secret saved in app" : "Secret set in server settings") : "Not set"}</span>
        </div>
        <input
          id="googleClientSecret"
          className={`input${p.secretError ? " bad" : ""}`}
          type="password"
          autoComplete="off"
          value={p.secretValue}
          onChange={(e) => p.onSecret(e.target.value)}
          placeholder={p.secretSet ? "••••••••  (type to replace)" : "GOCSPX-…"}
        />
        <div className="hint">The secret is write-only: it is never shown again.</div>
        {p.secretError && <div className="err">{p.secretError}</div>}
      </div>
      <button type="button" className="btn small primary" onClick={p.saveDetails} disabled={p.busy || !p.canSaveDetails}>
        {p.busy ? "Saving…" : "Save Google details"}
      </button>
    </div>
  );

  return (
    <div className="gcard">
      <div className="gstate" role="status">
        <span className={`gdot ${state}`} aria-hidden="true" />
        <b>
          {state === "connected" && "Connected"}
          {state === "ready" && "Ready to connect"}
          {state === "none" && "Not set up yet"}
          {state === "problem" && "Needs attention"}
        </b>
        {g.email && state !== "none" && <span className="muted">&middot; {g.email}</span>}
      </div>

      {state === "problem" && (
        <div className="banner warn" role="alert">
          <Alert size={18} />
          <div>
            {g.problem}
            <div style={{ marginTop: 10, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <a className="btn small primary" href="/api/google/connect">
                Reconnect Google
              </a>
              {g.email && (
                <button type="button" className="btn small quiet" onClick={disconnect} disabled={working}>
                  Disconnect
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {state === "none" && (
        <>
          <p className="hint" style={{ margin: 0 }}>
            GlowLeaf sends and reads creator emails from your own Gmail. You set this up once, in three steps:
          </p>
          <ol className="gsteps">
            <li>
              <b>Create an OAuth client.</b> In Google Cloud Console, turn on the Gmail API, then create a credential of type <b>Web application</b>.
            </li>
            <li>
              <b>Add this redirect URI</b> to that client so Google can send you back here.
              {redirect}
            </li>
            <li>
              <b>Add yourself as a test user</b> on the OAuth consent screen while the app is in Testing.
            </li>
          </ol>
          <p className="hint" style={{ margin: 0 }}>Then paste the client's details here.</p>
          {fields}
        </>
      )}

      {state === "ready" && (
        <>
          <p className="hint" style={{ margin: 0 }}>Your Google details are saved. Sign in with Google to let GlowLeaf send and read creator emails.</p>
          <div>
            <a className="btn primary" href="/api/google/connect">
              Connect Google
            </a>
          </div>
          <details className="gmore">
            <summary>Change the client details or redirect URI</summary>
            {redirect}
            {fields}
          </details>
        </>
      )}

      {state === "connected" && (
        <>
          <p style={{ margin: 0 }}>
            Sending and receiving as <b>{g.email}</b>.{g.connectedAt ? <span className="muted"> Connected {when(g.connectedAt)}.</span> : null}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn small quiet" onClick={testEmail} disabled={working}>
              {working ? "Sending…" : "Send a test email to myself"}
            </button>
            <button type="button" className="btn small quiet" onClick={disconnect} disabled={working}>
              Disconnect
            </button>
          </div>
          <details className="gmore">
            <summary>Change the client details</summary>
            {redirect}
            {fields}
          </details>
        </>
      )}

      {result && (
        <div className={`banner${result.ok ? " ok" : " warn"}`} role="status">
          {result.ok ? <CheckCircle size={18} /> : <Alert size={18} />}
          <div>{result.text}</div>
        </div>
      )}
    </div>
  );
}
