"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRuns } from "@/lib/ui/api";
import { GlowLeafLogo } from "./GlowLeafLogo";

export function Nav() {
  const pathname = usePathname() || "/";
  const { data } = useRuns();
  const latest = data?.runs?.[0];
  const needsYou = latest?.status === "ACTIVE" || latest?.status === "COMPLETE" ? (latest?.counts.ESCALATED ?? 0) : 0;

  const items = [
    { href: "/", label: "Upload", active: pathname === "/" },
    { href: "/run", label: "Run", active: pathname.startsWith("/run") },
    { href: "/settings", label: "Settings", active: pathname.startsWith("/settings") },
  ];

  return (
    <>
    <Link href="/" className="brand" aria-label="GlowLeaf home">
      <GlowLeafLogo size={34} />
      <span className="word">GlowLeaf</span>
    </Link>
    <nav className="nav" aria-label="Main">
      {items.map((it) => (
        <Link key={it.href} href={it.href} aria-current={it.active ? "page" : undefined}>
          {it.label}
          {it.label === "Run" && needsYou > 0 ? (
            <span className="badge" aria-label={`${needsYou} need your decision`}>
              {needsYou}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
    </>
  );
}
