"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { mockRequest } from "./mock";
import type { AppStatus, InvitationDetail, RunDetail, RunSummary } from "./types";

export function isMock(): boolean {
  if (process.env.NEXT_PUBLIC_MOCK === "1") return true;
  if (typeof window === "undefined") return false;
  try {
    const q = new URL(window.location.href).searchParams.get("mock");
    if (q === "1") {
      sessionStorage.setItem("glowleaf-mock", "1");
      return true;
    }
    if (q === "0") {
      sessionStorage.removeItem("glowleaf-mock");
      return false;
    }
    return sessionStorage.getItem("glowleaf-mock") === "1";
  } catch {
    return false;
  }
}

export type ApiResult<T = unknown> = { ok: boolean; status: number; data: T };

export async function request<T = unknown>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  if (isMock()) {
    await new Promise((r) => setTimeout(r, 150));
    const r = mockRequest(url, (init?.method ?? "GET").toUpperCase(), init?.body ?? null);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, data: r.data as T };
  }
  const res = await fetch(url, init);
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

async function fetcher<T>(url: string): Promise<T> {
  const r = await request<T>(url);
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.data;
}

export function postJson<T = unknown>(url: string, body?: unknown, headers?: Record<string, string>) {
  return request<T>(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(headers ?? {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function tickNow() {
  return postJson<{ ok: boolean }>("/api/tick", {}, { "x-ui": "1" });
}

/** Re-renders on an interval; use for countdowns and "updated Xs ago". */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function useStatus() {
  const s = useSWR<AppStatus>("/api/status", fetcher, { refreshInterval: 15_000 });
  return s;
}

function usePollMs(): number {
  const { data } = useStatus();
  return data?.demoMode ? 3000 : 5000;
}

export function useRuns() {
  const ms = usePollMs();
  return useSWR<{ runs: RunSummary[] }>("/api/runs", fetcher, { refreshInterval: ms });
}

export function useRun(id: string | null) {
  const ms = usePollMs();
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const swr = useSWR<RunDetail>(id ? `/api/runs/${id}` : null, fetcher, {
    refreshInterval: ms,
    keepPreviousData: true,
    onSuccess: () => setUpdatedAt(Date.now()),
  });
  return { ...swr, updatedAt };
}

export function useInvitation(id: string | null) {
  const ms = usePollMs();
  return useSWR<InvitationDetail>(id ? `/api/invitations/${id}` : null, fetcher, {
    refreshInterval: ms,
    keepPreviousData: true,
  });
}
