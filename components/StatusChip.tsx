import type { InvStatus } from "@/lib/ui/types";
import { STATUS_LABEL } from "@/lib/ui/format";
import { CheckCircle, ClockOff, Flag, XCircle } from "./Icons";

export function StatusChip({ status }: { status: InvStatus }) {
  const inProgress = status === "QUEUED" || status === "AWAITING";
  const cls = inProgress ? "IN_PROGRESS" : status;
  return (
    <span className={`chip ${cls}`}>
      {status === "CONFIRMED" && <CheckCircle size={14} />}
      {status === "DECLINED" && <XCircle size={14} />}
      {status === "NO_RESPONSE" && <ClockOff size={14} />}
      {status === "ESCALATED" && <Flag size={14} />}
      {inProgress && <span className="dot" aria-hidden="true" />}
      {STATUS_LABEL[status]}
    </span>
  );
}
