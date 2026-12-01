"use client";

import { useEffect, useRef, useState } from "react";
import { postJson, useInvitation } from "@/lib/ui/api";
import { WATCH_LEVEL_LABEL, dateOnly, dayTimeIST, inDuration, intentLabel, isInProgress, kindLabel, rupees, stageLabel, watchTone } from "@/lib/ui/format";
import type { Decision, Message } from "@/lib/ui/types";
import { EmailComposer } from "./EmailComposer";
import { Alert, CheckCircle, Close, Eye } from "./Icons";
import { StatusChip } from "./StatusChip";

export function Drawer({ id, now, onClose, onChanged, compose = false }: { id: string; now: number; onClose: () => void; onChanged: () => void; compose?: boolean }) {
  const { data, error, mutate } = useInvitation(id);
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [rawOpen, setRawOpen] = useState<Record<string, boolean>>({});
  const [previewOpen, setPreviewOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>("button, a[href], select, input, textarea, [tabindex]:not([tabindex='-1'])");
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const inv = data?.invitation;
  const decisionsByMsg = new Map<string, Decision[]>();
  for (const d of data?.decisions ?? []) {
    decisionsByMsg.set(d.messageId, [...(decisionsByMsg.get(d.messageId) ?? []), d]);
  }
  // newest first, per the design
  const msgs: Message[] = [...(data?.messages ?? [])].reverse();

  async function markHandled() {
    setBusy(true);
    await postJson(`/api/invitations/${id}/handled`);
    await mutate();
    onChanged();
    setBusy(false);
  }

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Invitation details" ref={ref}>
        <button className="close" onClick={onClose} aria-label="Close details" ref={closeRef}>
          <Close size={18} />
        </button>

        {!inv && !error && (
          <div style={{ display: "grid", gap: 14, marginTop: 40 }} aria-busy="true">
            <div className="skel" style={{ height: 28, width: "40%" }} />
            <div className="skel" style={{ height: 44, width: "70%" }} />
            <div className="skel" style={{ height: 120 }} />
            <div className="skel" style={{ height: 200 }} />
          </div>
        )}
        {!inv && error && (
          <div className="banner warn" style={{ marginTop: 56 }}>
            Can't load this invitation right now. Retrying…
          </div>
        )}

        {inv && (
          <>
            <p className="eyebrow" style={{ marginBottom: 0 }}>
              {inv.inviteCode} · {inv.campaign}
            </p>
            <h2>{inv.creatorName}</h2>
            <div className="email">
              {inv.creatorEmail} · {inv.niche}
            </div>
            <div className="chips">
              <StatusChip status={inv.status} />
              {stageLabel(inv) && <span className="muted" style={{ fontSize: 13 }}>{stageLabel(inv)}</span>}
            </div>
            {isInProgress(inv.status) && (
              <p className="nextline">
                {inv.optedOut
                  ? "Do not contact: no further emails will be sent."
                  : inv.nextAction
                    ? `Next: ${inv.nextAction.text} (${inDuration(inv.nextAction.at, now)})`
                    : "Next: waiting for the first check"}
              </p>
            )}

            {(inv.reason || inv.deliveryProblem) && (
              <section className="whatnow" aria-label="What happened">
                <div className="t">What happened</div>
                {inv.reason && <p>{inv.reason}</p>}
                {inv.deliveryProblem && !(inv.reason && inv.reason.includes(inv.deliveryProblem)) && (
                  <p className="dprob" role="note">
                    <Alert size={16} />
                    <span>
                      <b>An email couldn't be sent.</b> {inv.deliveryProblem}
                    </span>
                  </p>
                )}
              </section>
            )}

            {inv.watch && inv.watch.signals.length > 0 && (
              <section className={`noticed ${watchTone(inv.watch.level)}`} aria-label="What GlowLeaf noticed">
                <div className="t">
                  <Eye size={15} /> What GlowLeaf noticed
                </div>
                <ul>
                  {inv.watch.signals.map((s, i) => (
                    <li key={`${s.code}-${i}`}>
                      <span className="sigtop">
                        <b>{s.label}</b>
                        <span className={`lvl ${watchTone(s.level)}`}>{WATCH_LEVEL_LABEL[s.level]}</span>
                      </span>
                      {s.quote && <q>{s.quote}</q>}
                    </li>
                  ))}
                </ul>
                <p className="outcome">{inv.watch.escalated ? "GlowLeaf held the conversation and emailed you." : "Noted only: GlowLeaf carried on as normal."}</p>
              </section>
            )}

            <div className="replyaddr" role="note">
              <div className="k">Replies from this creator</div>
              <p>Replies land in the connected Gmail and are matched to this invitation automatically, usually within about 15 seconds.</p>
              {inv.replyAddress && (
                <>
                  <code>{inv.replyAddress}</code>
                  <button type="button" className="btn small quiet" onClick={() => navigator.clipboard?.writeText(inv.replyAddress!)}>
                    Copy reply address
                  </button>
                </>
              )}
            </div>

            <div className="kv">
              <div className="it">
                <div className="k">Standard fee</div>
                <div className="v">{rupees(inv.standardFee)}</div>
              </div>
              <div className="it mgr" title="Visible to you only. Never sent to creators.">
                <div className="k">Max approved (you only)</div>
                <div className="v">{rupees(inv.maxFee)}</div>
              </div>
              <div className="it">
                <div className="k">Current offer</div>
                <div className="v">{rupees(inv.currentFee)}</div>
              </div>
              <div className="it">
                <div className="k">Agreed fee</div>
                <div className="v">{rupees(inv.agreedFee)}</div>
              </div>
              <div className="it" style={{ gridColumn: "1 / -1" }}>
                <div className="k">Brief</div>
                <div className="v" style={{ fontSize: 15, fontWeight: 700 }}>
                  {inv.product} · {inv.deliverable} · live by {dateOnly(inv.postDeadline)}
                </div>
              </div>
            </div>

            {inv.status === "ESCALATED" && (
              <div className="esc-detail">
                <div className="t">Needs your decision</div>
                {inv.escalationQuote && <p className="q">“{inv.escalationQuote}”</p>}
                <div style={{ fontSize: 14 }}>
                  <b>Why escalated:</b> {inv.escalationReason ?? "Outside the brief"}
                </div>
                <div style={{ fontSize: 14, marginTop: 4 }}>
                  We sent the creator a holding note. GlowLeaf has neither accepted nor declined the request.
                </div>
                <div style={{ marginTop: 14 }}>
                  {inv.escalationHandled ? (
                    <span className="handled-tag">
                      <CheckCircle size={16} /> Marked as handled
                    </span>
                  ) : (
                    <button className="btn small" onClick={markHandled} disabled={busy}>
                      Mark handled
                    </button>
                  )}
                </div>
                <p className="n">
                  {inv.canWrite
                    ? `Write your reply below (with or without AI), or answer ${inv.creatorName.split(" ")[0]} from your own inbox. GlowLeaf won't email them anything else on its own.`
                    : `Reply to ${inv.creatorName.split(" ")[0]} from your own inbox. GlowLeaf will not email them again, and your choice is noted here only.`}
                </p>
              </div>
            )}

            <EmailComposer
              inv={inv}
              primary={inv.status === "ESCALATED"}
              startOpen={compose}
              onSent={async () => {
                await mutate();
                onChanged();
              }}
            />

            <section className="timeline" aria-label="Email thread">
              <h3>Thread · newest first</h3>
              {msgs.length === 0 && <p className="muted">No emails yet.</p>}
              {msgs.map((m) => {
                const decisions = decisionsByMsg.get(m.id) ?? [];
                const openRaw = !!rawOpen[m.id];
                const showPreview = !!previewOpen[m.id] && !!m.hasHtml;
                const long = m.body.split("\n").length > 4 || m.body.length > 240;
                return (
                  <div key={m.id} style={{ display: "grid", gap: 10 }}>
                    {decisions.map((d) => (
                      <DecisionCard key={d.id} d={d} defaultOpen={inv.status === "ESCALATED"} />
                    ))}
                    <div className={`msg ${m.direction}`}>
                      <div className="head">
                        <b>{m.direction === "out" ? (/^MANAGER/i.test(m.kind) ? kindLabel(m.kind) : `GlowLeaf · ${kindLabel(m.kind)}`) : inv.creatorName.split(" ")[0]}</b>
                        <span>{dayTimeIST(m.at)}</span>
                        {m.sendState === "failed" && <span className="failed">Failed to send</span>}
                        {m.sendState === "queued" && <span>Queued</span>}
                        {m.matchedBy && m.matchedBy !== "token" && <span className="flagtag">matched by {m.matchedBy}</span>}
                        {m.flags.map((f) => (
                          <span key={f} className="flagtag">
                            {f.replace(/_/g, " ")}
                          </span>
                        ))}
                      </div>
                      {m.sendProblem && (
                        <p className="dprob" role="note">
                          <Alert size={14} />
                          <span>
                            <b>This email wasn't sent:</b> {m.sendProblem}
                          </span>
                        </p>
                      )}
                      <div className="subj">{m.subject}</div>
                      {m.direction === "out" && (m.hasHtml || m.attachment) && (
                        <div className="msgtools">
                          {m.hasHtml && (
                            <div className="seg" role="group" aria-label="Email view">
                              <button type="button" aria-pressed={!showPreview} onClick={() => setPreviewOpen((s) => ({ ...s, [m.id]: false }))}>
                                Plain text
                              </button>
                              <button type="button" aria-pressed={showPreview} onClick={() => setPreviewOpen((s) => ({ ...s, [m.id]: true }))}>
                                Preview email
                              </button>
                            </div>
                          )}
                          {m.attachment && (
                            <a className="pdfchip" href={`/api/messages/${m.id}/pdf`} target="_blank" rel="noopener">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                <path d="M14 3v5h5M9 13h6M9 17h4" />
                              </svg>
                              Agreement PDF ({m.attachment === "CONFIRMED" ? "confirmed" : "offer"})
                            </a>
                          )}
                        </div>
                      )}
                      {showPreview ? (
                        <iframe
                          className="emailframe"
                          title={`Preview of: ${m.subject}`}
                          src={`/api/messages/${m.id}/preview`}
                          sandbox=""
                          loading="lazy"
                        />
                      ) : openRaw ? (
                        <div className="raw">{m.body}</div>
                      ) : (
                        <div className={`bubble${long ? " clamp" : ""}`}>{m.body}</div>
                      )}
                      {long && !showPreview && (
                        <button
                          className="linkbtn"
                          style={{ fontSize: 12, justifySelf: m.direction === "in" ? "end" : "start" }}
                          onClick={() => setRawOpen((s) => ({ ...s, [m.id]: !s[m.id] }))}
                          aria-expanded={openRaw}
                        >
                          {openRaw ? "Hide full email" : "Show full email"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          </>
        )}
      </aside>
    </>
  );
}

function DecisionCard({ d, defaultOpen }: { d: Decision; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="decision">
      <div className="two">
        <span className="tag ai">{d.classifiedBy === "ai" ? "Read by AI" : "Read by keywords"}</span>
        <span className="tag rules">Decided by rules</span>
        <button
          className="linkbtn"
          style={{ marginLeft: "auto", fontSize: 12 }}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? "Hide" : "Why?"}
        </button>
      </div>
      {d.evaluation && d.evaluation.signals.length > 0 && (
        <div className="sigchips" aria-label="Noticed in this reply">
          {d.evaluation.signals.map((s, i) => (
            <span key={`${s.code}-${i}`} className={`sigchip ${watchTone(s.level)}`} title={s.quote ? `“${s.quote}”` : undefined}>
              <Eye size={12} /> {s.label}
            </span>
          ))}
        </div>
      )}
      <div style={{ fontWeight: 800 }}>
        {intentLabel(d.intent)}
        {d.amount != null ? ` · ${rupees(d.amount)}` : ""}
      </div>
      {open && (
        <dl style={{ marginTop: 8 }}>
          <dt>Rule</dt>
          <dd>{d.rule}</dd>
          {d.capCheck && (
            <>
              <dt>Cap check</dt>
              <dd>
                {d.capCheck.ask != null ? `Asked ${rupees(d.capCheck.ask)}` : "No amount"} · standard {rupees(d.capCheck.standard)} · cap{" "}
                {rupees(d.capCheck.max)} · {d.capCheck.ok ? "within cap" : "over cap"}
              </dd>
            </>
          )}
        </dl>
      )}
    </div>
  );
}
