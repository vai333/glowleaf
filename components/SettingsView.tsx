"use client";

import { useEffect, useState } from "react";
import { agoShort, timeIST } from "@/lib/ui/format";
import { isMock, postJson, tickNow, useNow, useRun, useRuns, useStatus } from "@/lib/ui/api";
import { Alert, CheckCircle, Refresh } from "./Icons";
import { SettingsForm } from "./SettingsForm";

const CANNED = [
  "Yes, Rs 12000 works",
  "Can you do 15k?",
  "Can you do 40k? I have 200k followers and another brand offered me more.",
  "Sure, happy to do it",
  "Please stop emailing me",
  "Can I get 3 months exclusivity?",
  "Dekhte hain",
];

export function SettingsView() {
  const { data: st, error } = useStatus();
  const now = useNow(1000);
  const { data: runs } = useRuns();
  const latest = runs?.runs?.[0];
  const { data: run, mutate } = useRun(latest?.id ?? null);
  const [inv, setInv] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [gres, setGres] = useState<{ ok: boolean; text: string } | null>(null);

  // Google sends the user back here with ?google=connected or ?google=error&reason=...
  useEffect(() => {
    const u = new URL(window.location.href);
    const g = u.searchParams.get("google");
    if (g === "connected") setGres({ ok: true, text: "Google is connected. GlowLeaf can now send and read creator emails." });
    else if (g === "error") setGres({ ok: false, text: u.searchParams.get("reason") || "Google didn't connect. Please try again." });
    else return;
    if (isMock()) return; // in mock mode ?google= doubles as the state toggle, so leave it in place
    u.searchParams.delete("google");
    u.searchParams.delete("reason");
    window.history.replaceState(null, "", u.pathname + (u.search || ""));
  }, []);

  async function send() {
    if (!inv || !text.trim()) return;
    setBusy(true);
    setMsg(null);
    const r = await postJson<{ ok: boolean; error?: string }>("/api/demo/reply", { invitationId: inv, text: text.trim() });
    setBusy(false);
    if (r.ok) {
      setMsg({ ok: true, text: "Reply sent through the real pipeline. Watch the run page update." });
      setText("");
      mutate();
    } else {
      setMsg({ ok: false, text: r.data?.error ?? `That didn't work (error ${r.status}).` });
    }
  }

  async function tick() {
    setBusy(true);
    const r = await tickNow();
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? "Check complete." : "Couldn't run the check." });
    mutate();
  }

  const invitations = run?.invitations ?? [];

  return (
    <div className="page">
      <p className="eyebrow">Settings</p>
      <h1 className="headline sm">
        Make it <span className="accent">yours</span>
      </h1>
      <p className="lede muted">Everything here is editable and saved in the app. Connect your Google account, then change the sender name, test inbox, timing, reply reader and keys, and press Save. Below, you can play a creator and watch the system respond.</p>

      {error && !st && (
        <div className="banner warn" style={{ marginTop: 24 }} role="alert">
          <Alert size={18} />
          <div>Can't load settings right now.</div>
        </div>
      )}

      {gres && (
        <div className={`banner${gres.ok ? " ok" : " warn"}`} style={{ marginTop: 24 }} role="status">
          {gres.ok ? <CheckCircle size={20} /> : <Alert size={20} />}
          <div>{gres.text}</div>
        </div>
      )}
      {st?.devRedirect && (
        <div className="banner ok" style={{ marginTop: 12 }}>
          <CheckCircle size={20} />
          <div>
            <b>Safe mode.</b> All creator emails are being redirected to <b>{st.devRedirect}</b>. No real creator is contacted.
          </div>
        </div>
      )}

      <SettingsForm />

      <p className="muted" style={{ marginTop: 20, fontSize: 14 }}>
        Last background check: {st?.lastTickAt ? `${agoShort(st.lastTickAt, now)} (${timeIST(st.lastTickAt)})` : st ? "never. The scheduler pings every minute once deployed." : "…"}
      </p>

      <section className="section" aria-label="Demo">
        <h2 className="section-title">Play a creator</h2>
        <div className="card solid" style={{ marginTop: 16 }}>
          {!latest ? (
            <p className="muted">Upload a roster first. Then pick an invitation here and reply as the creator.</p>
          ) : (
            <>
              <label className="field" htmlFor="demo-inv">
                Invitation ({latest.campaign})
              </label>
              <select id="demo-inv" className="input" value={inv} onChange={(e) => setInv(e.target.value)}>
                <option value="">Choose an invitation…</option>
                {invitations.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.inviteCode} · {i.creatorName} · {i.status.replace("_", " ").toLowerCase()}
                  </option>
                ))}
              </select>

              <div className="canned" role="group" aria-label="Sample replies">
                {CANNED.map((c) => (
                  <button key={c} className="pill" onClick={() => setText(c)}>
                    {c.length > 34 ? c.slice(0, 32) + "…" : c}
                  </button>
                ))}
              </div>

              <label className="field" htmlFor="demo-text">
                Creator's reply
              </label>
              <textarea
                id="demo-text"
                className="input"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type what the creator would write…"
              />

              <div style={{ display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
                <button className="btn primary" onClick={send} disabled={busy || !inv || !text.trim()}>
                  Send as creator
                </button>
                <button className="btn quiet" onClick={tick} disabled={busy}>
                  <Refresh size={14} /> Run tick now
                </button>
              </div>
              {msg && (
                <div className={`banner${msg.ok ? " ok" : " warn"}`} style={{ marginTop: 16 }} role="status">
                  {msg.ok ? <CheckCircle size={18} /> : <Alert size={18} />}
                  <div>{msg.text}</div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
