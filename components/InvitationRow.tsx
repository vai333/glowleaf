import { useState } from "react";
import type { Invitation } from "@/lib/ui/types";
import { inDuration, isInProgress, rupees, stageLabel } from "@/lib/ui/format";
import { Alert, ArrowRight, Ban, Eye } from "./Icons";
import { watchTone } from "@/lib/ui/format";
import { StatusChip } from "./StatusChip";

export function InvitationRow({ inv, now, onOpen }: { inv: Invitation; now: number; onOpen: (id: string) => void }) {
  const progress = isInProgress(inv.status);
  const stage = stageLabel(inv);
  const noContact = inv.optedOut;
  const [more, setMore] = useState(false);
  const reason = inv.reason?.trim() || null;
  // the reason often already quotes the delivery problem; don't show the same sentence twice
  const problem = inv.deliveryProblem && !(reason && reason.includes(inv.deliveryProblem)) ? inv.deliveryProblem : null;

  // evaluation engine: something noticed in a reply (noted only) or the reason the conversation was held
  const w = inv.watch && inv.watch.signals.length ? inv.watch : null;
  const firstSignal = w?.signals[0] ?? null;
  const moreSignals = w ? w.signals.length - 1 : 0;
  const noticed = w && !w.escalated ? firstSignal : null;
  const held = w && w.escalated && !inv.escalationReason?.trim() ? firstSignal : null;
  const notice = noticed ?? held;

  let nextText: React.ReactNode;
  if (noContact) {
    nextText = (
      <span className="txt" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <Ban size={14} /> Do not contact: no further emails
      </span>
    );
  } else if (progress && inv.nextAction) {
    nextText = (
      <span className="txt">
        Next: {inv.nextAction.text} <span className="when">({inDuration(inv.nextAction.at, now)})</span>
      </span>
    );
  } else if (progress) {
    nextText = <span className="txt">Next: waiting for the first check</span>;
  } else if (inv.status === "ESCALATED") {
    nextText = <span className="txt" style={{ fontWeight: 800 }}>{inv.escalationHandled ? "Handled by you" : "Needs you"}</span>;
  } else if (inv.status === "CONFIRMED") {
    nextText = <span className="txt">Locked at {rupees(inv.agreedFee)}</span>;
  } else if (inv.status === "DECLINED") {
    nextText = <span className="txt">Closed as declined</span>;
  } else {
    nextText = <span className="txt">No reply, closed</span>;
  }

  const sub =
    inv.status === "ESCALATED"
      ? (inv.escalationReason ?? "Needs your decision")
      : stage;

  return (
    <div className="rowwrap">
    <button
      type="button"
      className={`row${progress ? "" : " finished"}${noContact ? " noreach" : ""}`}
      onClick={() => onOpen(inv.id)}
      aria-label={`${inv.inviteCode} ${inv.creatorName}, open details`}
    >
      <span className="who">
        <span className="code">{inv.inviteCode}</span>
        <span className="name">{inv.creatorName}</span>
        <span className="sub">
          {inv.niche} · {inv.product}
        </span>
      </span>
      <span className="state">
        <StatusChip status={inv.status} />
        {sub ? <span className="sub">{sub}</span> : null}
      </span>
      <span className="fee">
        {inv.status === "CONFIRMED" ? rupees(inv.agreedFee) : rupees(inv.currentFee)}
        <small>{inv.status === "CONFIRMED" ? "agreed" : `max ${rupees(inv.maxFee)}`}</small>
      </span>
      <span className="next">
        {nextText}
        <span className="go">
          <ArrowRight size={16} />
        </span>
      </span>
    </button>
    {(reason || problem || notice) && (
      <div className="whyline">
        {reason && (
          <p className={`rtxt${more ? " open" : ""}`}>
            <span className="lbl">Why:</span> {reason}
          </p>
        )}
        {reason && reason.length > 90 && (
          <button type="button" className="linkbtn whytoggle" onClick={() => setMore((m) => !m)} aria-expanded={more}>
            {more ? "Show less" : "Read more"}
          </button>
        )}
        {notice && w && (
          <p className={`noticeline ${held ? "warn" : watchTone(noticed!.level)}`} title={notice.quote ? `“${notice.quote}”` : undefined}>
            <Eye size={15} />
            <span>
              <b>{held ? "Held because:" : "Noticed:"}</b> {notice.label}
              {moreSignals > 0 ? ` +${moreSignals} more` : ""}
            </span>
          </p>
        )}
        {problem && (
          <p className="dprob" role="note">
            <Alert size={15} />
            <span>
              <b>Email not sent.</b> {problem}
            </span>
          </p>
        )}
      </div>
    )}
    </div>
  );
}
