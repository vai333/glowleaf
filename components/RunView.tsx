"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { agoShort, AMBER_AT_MS, clock, inDuration, isInProgress, rupees, TWO_HOURS_MS } from "@/lib/ui/format";
import { postJson, tickNow, useNow, useRun } from "@/lib/ui/api";
import type { Counts, Invitation, RunDetail, Unmatched } from "@/lib/ui/types";
import { Drawer } from "./Drawer";
import { GoogleNotice } from "./GoogleNotice";
import { Alert, CheckCircle, ClockOff, Chevron, Download, Flag, Refresh, XCircle } from "./Icons";
import { InvitationRow } from "./InvitationRow";

type FilterKey = keyof Counts;

const TILES: { key: FilterKey; label: string; icon: React.ReactNode }[] = [
  { key: "CONFIRMED", label: "Confirmed", icon: <CheckCircle size={13} /> },
  { key: "DECLINED", label: "Declined", icon: <XCircle size={13} /> },
  { key: "NO_RESPONSE", label: "No response", icon: <ClockOff size={13} /> },
  { key: "ESCALATED", label: "Escalated", icon: <Flag size={13} /> },
  { key: "IN_PROGRESS", label: "In progress", icon: <span className="dot" aria-hidden="true" /> },
];

function matches(inv: Invitation, f: FilterKey): boolean {
  if (f === "IN_PROGRESS") return isInProgress(inv.status);
  return inv.status === f;
}

function statusLine(d: RunDetail, now: number): string {
  const { run, counts } = d;
  const esc = counts.ESCALATED;
  const needs = esc ? ` ${esc} ${esc === 1 ? "needs" : "need"} your decision.` : "";
  if (run.status === "REJECTED") return "This file didn't pass validation, so nothing was sent.";
  if (run.status === "COMPLETE" || counts.IN_PROGRESS === 0) return `Everyone is accounted for.${needs}`;
  const n = counts.IN_PROGRESS;
  const when = d.nextCheckAt ? ` Next check ${inDuration(d.nextCheckAt, now)}.` : "";
  return `${n} ${n === 1 ? "creator is" : "creators are"} still being chased.${when}${needs}`;
}

export function RunView({ id }: { id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get("inv");
  const composeOpen = params.get("compose") === "1";
  const { data, error, mutate, updatedAt } = useRun(id);
  const now = useNow(1000);
  const [filter, setFilter] = useState<FilterKey | null>(null);
  const [showFinished, setShowFinished] = useState(false);
  const [ticking, setTicking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const open = useCallback(
    (invId: string, compose = false) => {
      const q = new URLSearchParams(params.toString());
      q.set("inv", invId);
      if (compose) q.set("compose", "1");
      else q.delete("compose");
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );
  const close = useCallback(() => {
    const q = new URLSearchParams(params.toString());
    q.delete("inv");
    q.delete("compose");
    const s = q.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }

  async function runTick() {
    setTicking(true);
    try {
      const r = await tickNow();
      flash(r.ok ? "Checked just now" : "Couldn't run the check. Try again.");
      await mutate();
    } finally {
      setTicking(false);
    }
  }

  const groups = useMemo(() => {
    const invs = data?.invitations ?? [];
    const esc = invs.filter((i) => i.status === "ESCALATED");
    const prog = invs
      .filter((i) => isInProgress(i.status))
      .sort((a, b) => {
        const at = a.nextAction ? new Date(a.nextAction.at).getTime() : Infinity;
        const bt = b.nextAction ? new Date(b.nextAction.at).getTime() : Infinity;
        return at - bt;
      });
    const fin = invs
      .filter((i) => !isInProgress(i.status) && i.status !== "ESCALATED")
      .sort((a, b) => (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""));
    return { esc, prog, fin, all: invs };
  }, [data]);

  if (!data && !error) return <RunSkeleton />;
  if (!data) {
    return (
      <div className="page">
        <h1 className="headline sm">
          Can't find <span className="accent">this run</span>
        </h1>
        <div className="banner warn" style={{ marginTop: 28 }} role="alert">
          <Alert size={20} />
          <div>
            We couldn't load this run. It may have been removed, or the connection dropped.{" "}
            <button className="linkbtn" onClick={() => mutate()}>
              Try again
            </button>{" "}
            or <Link href="/">upload a new roster</Link>.
          </div>
        </div>
      </div>
    );
  }

  const { run, counts } = data;
  const start = new Date(run.uploadedAt).getTime();
  const end = run.completedAt ? new Date(run.completedAt).getTime() : now;
  const elapsed = Math.max(0, end - start);
  const pct = Math.min(100, (elapsed / TWO_HOURS_MS) * 100);
  const late = run.status !== "COMPLETE" && elapsed >= AMBER_AT_MS;
  const needsYou = groups.esc.filter((i) => !i.escalationHandled);
  const total = groups.all.length;

  const filtered = filter ? groups.all.filter((i) => matches(i, filter)) : null;
  const unmatched: Unmatched[] = data.unmatched ?? [];

  return (
    <div className="page">
      <GoogleNotice />
      <div className="run-head">
        <div>
          <p className="eyebrow">{run.fileName}</p>
          <h1 className="headline sm">
            Run for <span className="accent">{run.campaign}</span>
          </h1>
        </div>
        <div className="actions">
          <span className="updated" role="status" aria-live="off">
            {error ? "Can't refresh. Retrying… " : ""}Updated {updatedAt ? agoShort(new Date(updatedAt).toISOString(), now) : "…"}
          </span>
          {run.status === "ACTIVE" && (
            <button className="btn small" onClick={runTick} disabled={ticking}>
              <Refresh size={14} /> {ticking ? "Checking…" : "Run tick now"}
            </button>
          )}
          {run.status !== "REJECTED" && (
            <div className="founder">
              <a className="btn small quiet" href={`/api/runs/${run.id}/founder-report`} download>
                <Download size={14} /> Download founder summary (Excel)
              </a>
              <span className="cap">Ready to forward to the founder</span>
            </div>
          )}
        </div>
      </div>

      <p className="lede" style={{ fontWeight: 700 }}>
        {statusLine(data, now)}
      </p>

      {error && (
        <div className="banner" style={{ marginTop: 16 }} role="status">
          <Alert size={18} />
          <div>Can't refresh right now. Showing the last good data. Retrying…</div>
        </div>
      )}

      {(data.deliveryProblems?.length ?? 0) > 0 && (
        <div className="banner warn reveal" style={{ marginTop: 16 }} role="alert">
          <Alert size={20} />
          <div>
            <b>
              {data.deliveryProblems!.length} {data.deliveryProblems!.length === 1 ? "email couldn't be sent" : "emails couldn't be sent"}.
            </b>{" "}
            Nobody is lost: these creators are accounted for below, but they didn't get the message.
            <ul className="dlist">
              {data.deliveryProblems!.map((p, i) => (
                <li key={`${p.inviteCode}-${i}`}>
                  <b>
                    {p.inviteCode} · {p.creatorName}:
                  </b>{" "}
                  {p.text}
                </li>
              ))}
            </ul>
            <Link href="/settings" className="linkbtn">
              Open Settings to fix the sender
            </Link>
          </div>
        </div>
      )}

      {run.status === "COMPLETE" && (
        <div className="banner ok reveal" style={{ marginTop: 20 }}>
          <CheckCircle size={20} />
          <div>
            <b>
              All {total} resolved
              {run.completedAt ? ` in ${clock(elapsed)} hours` : ""}.
            </b>{" "}
            {run.summaries.length
              ? `Summary email sent to ${run.summaries.map((s) => s.managerEmail).join(", ")}.`
              : run.summarySentAt
                ? "Summary email sent to you."
                : "Your summary email is on its way."}
          </div>
        </div>
      )}

      <section className="tiles" aria-label="Filter by status">
        {TILES.map((t) => {
          const n = counts[t.key];
          return (
            <button
              key={t.key}
              className={`tile${t.key === "ESCALATED" ? " escalated" : ""}${t.key === "ESCALATED" && n > 0 ? " has" : ""}`}
              aria-pressed={filter === t.key}
              onClick={() => setFilter((f) => (f === t.key ? null : t.key))}
            >
              <span className="n">{n}</span>
              <span className="l">
                {t.icon}
                {t.label}
              </span>
            </button>
          );
        })}
      </section>

      <section className="meta" aria-label="Totals and time">
        <div className="stat">
          <div className="k">Committed</div>
          <div className="v">{rupees(data.committed)}</div>
        </div>
        <div className="progress">
          <div className="top">
            <span>
              Elapsed <b>{clock(elapsed)}</b> of 2:00 hours
            </span>
            <span>{run.status === "COMPLETE" ? "Done" : late ? "Wrapping up soon" : "On track"}</span>
          </div>
          <div
            className={`bar${late ? " late" : ""}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={120}
            aria-valuenow={Math.min(120, Math.round(elapsed / 60000))}
            aria-label="Time elapsed out of two hours"
          >
            <i style={{ width: `${pct}%` }} />
          </div>
        </div>
      </section>

      {needsYou.length > 0 && (
        <section className="band reveal" aria-label="Needs you">
          <h2>
            <Flag size={26} /> Needs you ({needsYou.length})
          </h2>
          <p className="sub">These are outside the brief. GlowLeaf has neither agreed nor declined. Each one also came to you by email.</p>
          <div className="esc-list">
            {needsYou.map((i) => (
              <div className="esc-card" key={i.id}>
                <div>
                  <div className="who">
                    {i.inviteCode} · {i.creatorName}
                  </div>
                  <div className="why">{i.escalationReason ?? "Outside the brief"}</div>
                </div>
                <div className="esc-btns">
                  <button className="btn small quiet" onClick={() => open(i.id, true)}>
                    Write reply
                  </button>
                  <button className="btn small" onClick={() => open(i.id)}>
                    Review
                  </button>
                </div>
                {i.escalationQuote && <div className="quote">“{i.escalationQuote}”</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {unmatched.length > 0 && (
        <UnmatchedPanel
          items={unmatched}
          invitations={groups.all}
          onDone={() => {
            flash("Reply attached");
            mutate();
          }}
        />
      )}

      <div className="section">
        {filtered ? (
          <>
            <h2 className="section-title">
              {TILES.find((t) => t.key === filter)?.label}
              <span className="count">{filtered.length}</span>
              <button className="linkbtn" style={{ fontSize: 14, fontFamily: "var(--font-body)", textTransform: "none" }} onClick={() => setFilter(null)}>
                Clear filter
              </button>
            </h2>
            <div className="list">
              {filtered.length === 0 ? (
                <div className="empty">Nothing here right now.</div>
              ) : (
                filtered.map((i) => <InvitationRow key={i.id} inv={i} now={now} onOpen={open} />)
              )}
            </div>
          </>
        ) : (
          <>
            <h2 className="section-title">
              Invitations <span className="count">{total}</span>
            </h2>
            {total === 0 ? (
              <div className="list">
                <div className="empty">
                  <div className="headline">Nothing yet</div>
                  The invitations from your file will appear here.
                </div>
              </div>
            ) : (
              <div className="list">
                {groups.esc.length + groups.prog.length === 0 && (
                  <div className="empty" style={{ padding: "28px 24px" }}>
                    Nothing is being chased. Everyone is accounted for.
                  </div>
                )}
                {[...groups.esc, ...groups.prog].map((i) => (
                  <InvitationRow key={i.id} inv={i} now={now} onOpen={open} />
                ))}
                {groups.fin.length > 0 && (
                  <>
                    <button className="fold-btn" aria-expanded={showFinished} onClick={() => setShowFinished((s) => !s)}>
                      <span>Finished ({groups.fin.length})</span>
                      <span className="chev">
                        <Chevron size={16} />
                      </span>
                    </button>
                    {showFinished && groups.fin.map((i) => <InvitationRow key={i.id} inv={i} now={now} onOpen={open} />)}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {openId && <Drawer id={openId} now={now} onClose={close} onChanged={() => mutate()} compose={composeOpen} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function UnmatchedPanel({
  items,
  invitations,
  onDone,
}: {
  items: Unmatched[];
  invitations: Invitation[];
  onDone: () => void;
}) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function attach(inboundId: string) {
    const invitationId = choice[inboundId];
    if (!invitationId) return;
    setBusy(inboundId);
    const r = await postJson("/api/inbound/attach", { inboundId, invitationId });
    setBusy(null);
    if (r.ok) onDone();
  }

  return (
    <section className="section" aria-label="Needs review">
      <h2 className="section-title">
        Needs review <span className="count">{items.length}</span>
      </h2>
      <p className="muted" style={{ marginTop: 6, fontSize: 14 }}>
        These replies couldn't be matched to an invitation. GlowLeaf never guesses. Pick the right one and we'll process it.
      </p>
      <div className="unmatched">
        {items.map((u) => (
          <div className="um" key={u.id}>
            <div className="meta-line">
              From <b>{u.fromEmail}</b> · {u.subject}
            </div>
            <div className="snip">“{u.snippet}”</div>
            <div className="attach">
              <label className="sr-only" htmlFor={`att-${u.id}`}>
                Attach to invitation
              </label>
              <select
                id={`att-${u.id}`}
                className="input"
                value={choice[u.id] ?? ""}
                onChange={(e) => setChoice((c) => ({ ...c, [u.id]: e.target.value }))}
              >
                <option value="">Attach to an invitation…</option>
                {invitations.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.inviteCode} · {i.creatorName}
                  </option>
                ))}
              </select>
              <button className="btn small" disabled={!choice[u.id] || busy === u.id} onClick={() => attach(u.id)}>
                {busy === u.id ? "Attaching…" : "Attach"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function RunSkeleton() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading run">
      <div className="skel" style={{ height: 14, width: 160 }} />
      <div className="skel" style={{ height: 72, width: "62%", marginTop: 18 }} />
      <div className="skel" style={{ height: 22, width: "48%", marginTop: 24 }} />
      <div className="tiles">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skel" style={{ height: 92 }} />
        ))}
      </div>
      <div className="skel" style={{ height: 84, marginTop: 20, borderRadius: 20 }} />
      <div className="skel" style={{ height: 320, marginTop: 40, borderRadius: 24 }} />
    </div>
  );
}
