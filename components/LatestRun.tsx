"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useRuns } from "@/lib/ui/api";
import { Alert } from "./Icons";

export function LatestRun() {
  const router = useRouter();
  const { data, error } = useRuns();
  const latest = data?.runs?.[0];

  useEffect(() => {
    if (latest) router.replace(`/run/${latest.id}`);
  }, [latest, router]);

  if (!data && !error) {
    return (
      <div className="page" aria-busy="true">
        <div className="skel" style={{ height: 72, width: "55%" }} />
        <div className="skel" style={{ height: 22, width: "40%", marginTop: 24 }} />
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="page">
        <h1 className="headline sm">
          Can't reach <span className="accent">the server</span>
        </h1>
        <div className="banner warn" style={{ marginTop: 28 }} role="alert">
          <Alert size={20} />
          <div>We couldn't load your runs. Please refresh in a moment.</div>
        </div>
      </div>
    );
  }

  if (latest) return null;

  return (
    <div className="page">
      <h1 className="headline">
        No run <span className="accent">yet.</span>
      </h1>
      <p className="lede">Upload a creator list to begin. You'll see every creator and what happens next right here.</p>
      <div style={{ marginTop: 28 }}>
        <Link className="btn primary" href="/">
          Upload a roster
        </Link>
      </div>
    </div>
  );
}
