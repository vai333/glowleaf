"use client";

import { useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/ui/api";
import { rupees } from "@/lib/ui/format";
import type { DraftResponse, Invitation, SendResponse, Stance } from "@/lib/ui/types";
import { Alert, CheckCircle } from "./Icons";

type Props = {
  inv: Invitation & {
    managerEmail: string;
    campaign: string;
    canWrite?: boolean;
    writeBlockedReason?: string | null;
    replyContext?: { request: string | null; reason: string | null };
  };
  /** ESCALATED invitations show the composer open; others get a collapsed section. */
  primary: boolean;
  /** Open (and focus) straight away, e.g. from the "Write reply" button. */
  startOpen: boolean;
  onSent: () => void | Promise<void>;
};

const STANCES: { key: Stance; label: string; hint: string }[] = [
  { key: "agree", label: "Agree to their request", hint: "Say yes to what they asked for" },
  { key: "decline", label: "Decline politely", hint: "A kind, clear no" },
  { key: "ask", label: "Ask for details", hint: "Ask them one or two questions first" },
  { key: "custom", label: "My own terms", hint: "Put your own terms to them" },
];

const words = (s: string) => (s.match(/\S+/g) ?? []).length;

export function EmailComposer({ inv, primary, startOpen, onSent }: Props) {
  const first = inv.creatorName.split(" ")[0];
  const defaultSubject = `[${inv.inviteCode}] GlowLeaf x ${inv.product}`;

  const [open, setOpen] = useState(primary || startOpen);
  const [stance, setStance] = useState<Stance>("agree");
  const [notes, setNotes] = useState("");
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState("");
  const [by, setBy] = useState<"ai" | "template" | null>(null);
  const [previous, setPrevious] = useState<{ subject: string; body: string } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [cap, setCap] = useState<{ message: string; maxFee?: number; amounts: number[] } | null>(null);
  const [capOk, setCapOk] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // Open straight into the composer when asked to (from the "Write reply" button): scroll the drawer
  // to it and put the cursor on the first control. Done twice because the drawer is still sliding in.
  useEffect(() => {
    if (!startOpen) return;
    setOpen(true);
    const go = () => {
      const el = rootRef.current;
      const drawer = el?.closest<HTMLElement>(".drawer");
      if (el && drawer) {
        const top = el.getBoundingClientRect().top - drawer.getBoundingClientRect().top + drawer.scrollTop - 12;
        drawer.scrollTo({ top, behavior: "auto" });
      }
      el?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    };
    const t1 = setTimeout(go, 80);
    const t2 = setTimeout(go, 600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [startOpen]);

  // Grow the email box with its text (but never beyond a sensible height).
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 200), 460)}px`;
  }, [body, open]);

  // Any edit to the email clears an earlier "above the maximum" warning: it has to be re-checked.
  function editBody(v: string) {
    setBody(v);
    setSent(null);
    if (cap) {
      setCap(null);
      setCapOk(false);
    }
  }

  async function draft() {
    setDrafting(true);
    setDraftError(null);
    setSendError(null);
    setSent(null);
    const r = await postJson<DraftResponse>(`/api/invitations/${inv.id}/draft-email`, { stance, notes: notes.trim() });
    setDrafting(false);
    if (r.ok && r.data?.ok && r.data.body) {
      // never lose what the manager already wrote: keep it so "Undo" can bring it back
      if (body.trim() || subject !== defaultSubject) setPrevious({ subject, body });
      if (r.data.subject) setSubject(r.data.subject);
      setBody(r.data.body);
      setBy(r.data.by ?? "ai");
      setCap(null);
      setCapOk(false);
    } else {
      setDraftError(
        r.data?.message ?? r.data?.error ?? "The AI couldn't write a draft just now. Nothing was lost: you can write your own email below.",
      );
    }
  }

  async function send(confirmAboveCap: boolean) {
    if (sending) return;
    setSending(true);
    setSendError(null);
    setSent(null);
    // the invite ID must lead the subject so the creator and you can find the thread
    const trimmed = subject.trim() || defaultSubject;
    const finalSubject = trimmed.includes(`[${inv.inviteCode}]`) ? trimmed : `[${inv.inviteCode}] ${trimmed}`;
    const r = await postJson<SendResponse>(`/api/invitations/${inv.id}/send-email`, {
      subject: finalSubject,
      body: body.trim(),
      ...(confirmAboveCap ? { confirmAboveCap: true } : {}),
    });
    setSending(false);
    if (r.ok && r.data?.ok) {
      setSent(`Sent to ${inv.creatorName}. Replies come to ${inv.managerEmail}.`);
      setBody("");
      setBy(null);
      setPrevious(null);
      setCap(null);
      setCapOk(false);
      await onSent();
    } else if (r.status === 409 && r.data?.warning === "above_cap") {
      setCap({ message: r.data.message ?? "This email offers more than the approved maximum.", maxFee: r.data.maxFee, amounts: r.data.amounts ?? [] });
      setCapOk(false);
    } else {
      setSendError(
        r.data?.message ??
          r.data?.error ??
          (r.status === 0 || r.status >= 500
            ? "The email couldn't be sent just now. Your text is still here, so you can try again in a moment."
            : `The email wasn't sent (error ${r.status}). Your text is still here.`),
      );
    }
  }

  const blocked = inv.canWrite === false;
  const request = inv.replyContext?.request ?? (primary ? inv.escalationQuote : null);
  const canSend = words(body) >= 3 && !sending && !drafting;

  if (blocked && !inv.writeBlockedReason) return null; // nothing to say
  if (inv.canWrite === undefined) return null; // older backend: no composer

  if (blocked) {
    return (
      <section className="composer blocked" aria-label="Write to this creator">
        <p>
          <Alert size={16} /> <span>You can't email {first} from here. {inv.writeBlockedReason}</span>
        </p>
      </section>
    );
  }

  const header = (
    <div className="chead">
      <h3>{primary ? `Reply to ${first}` : "Write to this creator"}</h3>
      {!primary && (
        <button type="button" className="linkbtn" aria-expanded={open} aria-controls={`composer-${inv.id}`} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Write an email"}
        </button>
      )}
    </div>
  );

  return (
    <section className={`composer${primary ? " primary" : ""}`} aria-label={`Write to ${first}`} ref={rootRef} id={`composer-${inv.id}`}>
      {header}
      {open && (
        <div className="cbody">
          {request && (
            <blockquote className="creq">
              <span className="k">They asked:</span> “{request}”
            </blockquote>
          )}

          <p className="chint">Write your own email, or let AI write a first draft. Nothing is sent until you press Send.</p>

          <div className="stance" role="radiogroup" aria-label="How should the email respond?">
            <div className="lbl" id={`stance-${inv.id}`}>
              How should the email respond?
            </div>
            <div className="chipsrow">
              {STANCES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="radio"
                  aria-checked={stance === s.key}
                  tabIndex={stance === s.key ? 0 : -1}
                  className={`schip${stance === s.key ? " on" : ""}`}
                  onClick={() => setStance(s.key)}
                  onKeyDown={(e) => {
                    // arrow keys move between the choices, like any radio group
                    const i = STANCES.findIndex((x) => x.key === s.key);
                    const n = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % STANCES.length : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i + STANCES.length - 1) % STANCES.length : -1;
                    if (n >= 0) {
                      e.preventDefault();
                      setStance(STANCES[n].key);
                      (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus();
                    }
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <label className="field" htmlFor={`notes-${inv.id}`}>
            Your notes for the AI <span className="muted">(optional)</span>
          </label>
          <textarea
            id={`notes-${inv.id}`}
            className="input"
            style={{ minHeight: 64 }}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. OK to 3 months exclusivity if the fee becomes ₹16,000"
          />

          <div className="crow">
            <button type="button" className="btn small" onClick={draft} disabled={drafting || sending} data-autofocus>
              {drafting ? (
                <>
                  <span className="spin" aria-hidden="true" /> Writing…
                </>
              ) : (
                <>{by ? "Write it again with AI" : "Write it with AI"}</>
              )}
            </button>
            {previous && (
              <button
                type="button"
                className="linkbtn"
                onClick={() => {
                  setSubject(previous.subject);
                  setBody(previous.body);
                  setPrevious(null);
                  setBy(null);
                }}
              >
                Undo (bring back my text)
              </button>
            )}
            {by && (
              <span className={`aitag${by === "ai" ? "" : " tpl"}`}>{by === "ai" ? "Written by AI, please review" : "Starter draft (no AI key set)"}</span>
            )}
          </div>
          <div aria-live="polite">
            {draftError && (
              <div className="banner warn" style={{ marginTop: 12 }} role="alert">
                <Alert size={16} />
                <div>{draftError}</div>
              </div>
            )}
          </div>

          <label className="field" htmlFor={`subj-${inv.id}`} style={{ marginTop: 18 }}>
            Subject
          </label>
          <input id={`subj-${inv.id}`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
          <div className="chint" style={{ marginTop: 4 }}>
            We add {inv.inviteCode} at the start if it's missing.
          </div>

          <label className="field" htmlFor={`body-${inv.id}`} style={{ marginTop: 14 }}>
            Email to {first}
          </label>
          <textarea
            id={`body-${inv.id}`}
            ref={bodyRef}
            className="input composer-body"
            rows={10}
            value={body}
            onChange={(e) => editBody(e.target.value)}
            placeholder={`Hi ${first},\n\nType your email here, or press “Write it with AI” for a first draft.`}
          />

          {cap && (
            <div className="banner warn capwarn" role="alert">
              <Alert size={18} />
              <div>
                <b>This email goes above the approved maximum.</b>
                <p style={{ margin: "6px 0 0" }}>{cap.message}</p>
                {cap.amounts.length > 0 && (
                  <p style={{ margin: "6px 0 0", fontSize: 14 }}>
                    Amounts in your email: <b>{cap.amounts.map((a) => rupees(a)).join(", ")}</b>
                    {cap.maxFee != null && <> · approved maximum <b>{rupees(cap.maxFee)}</b></>}
                  </p>
                )}
                <label className="capcheck">
                  <input type="checkbox" checked={capOk} onChange={(e) => setCapOk(e.target.checked)} />
                  I understand this is above the approved maximum
                </label>
                <button type="button" className="btn small" style={{ marginTop: 10 }} disabled={!capOk || sending} onClick={() => send(true)}>
                  {sending ? "Sending…" : "Send anyway"}
                </button>
              </div>
            </div>
          )}

          <div aria-live="polite">
            {sendError && (
              <div className="banner warn" style={{ marginTop: 12 }} role="alert">
                <Alert size={16} />
                <div>{sendError}</div>
              </div>
            )}
            {sent && (
              <div className="banner ok" style={{ marginTop: 12 }} role="status">
                <CheckCircle size={16} />
                <div>{sent}</div>
              </div>
            )}
          </div>

          <div className="crow" style={{ marginTop: 14 }}>
            <button type="button" className="btn primary" onClick={() => send(false)} disabled={!canSend || !!cap}>
              {sending && !cap ? "Sending…" : `Send to ${inv.creatorName}`}
            </button>
            {words(body) < 3 && <span className="chint">Write at least a few words to send.</span>}
          </div>

          <p className="cnote">
            Sent from GlowLeaf with the invite ID in the subject. Replies go to you at {inv.managerEmail}, not back into GlowLeaf.
          </p>
        </div>
      )}
    </section>
  );
}
