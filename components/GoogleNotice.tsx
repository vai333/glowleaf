"use client";

import Link from "next/link";
import { useStatus } from "@/lib/ui/api";
import { Alert } from "./Icons";

/** A calm banner for Run and Upload: in live mode GlowLeaf cannot send until a Google account is connected. */
export function GoogleNotice() {
  const { data: st } = useStatus();
  if (!st || st.emailMode !== "live" || !st.google || st.google.connected) return null;
  return (
    <div className="banner warn gnotice" role="status" style={{ marginBottom: 20 }}>
      <Alert size={20} />
      <div>
        <b>GlowLeaf can't send email until Google is connected.</b>{" "}
        {st.google.problem ? st.google.problem : st.google.configured ? "Sign in with Google to let it send and read creator emails." : "Add your Google details and sign in first."}{" "}
        <Link href="/settings" className="linkbtn">
          Open Settings
        </Link>
      </div>
    </div>
  );
}
