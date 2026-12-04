"use client";

import { usePathname } from "next/navigation";

/**
 * True for pages opened by a secret link (a client's quote or visit summary now;
 * invoices and the client hub later). The address itself is the key, so these pages load
 * NO analytics of any kind and no marketing chrome: the link must never be
 * copied into Google, Meta, Vercel or our own page-view log.
 */
export function isPrivateLinkPath(pathname: string | null | undefined): boolean {
  const p = pathname ?? "/";
  return p.startsWith("/q/") || p.startsWith("/v/") || p.startsWith("/pay/") || p.startsWith("/hub/");
}

/**
 * True for routes that render their own application shell instead of the
 * public marketing chrome. The owner's dashboard (/admin) and the crew app (/crew) are standalone
 * apps: no marketing header, footer, offer modal, sticky CTA or ambience.
 */
export function isAppShellPath(pathname: string | null | undefined): boolean {
  const p = pathname ?? "/";
  return (
    p === "/admin" ||
    p.startsWith("/admin/") ||
    p === "/crew" ||
    p.startsWith("/crew/") ||
    isPrivateLinkPath(p)
  );
}

/**
 * Renders its children only on public pages. Server components (e.g. the
 * Footer) are passed in as children, so they stay server-rendered; this
 * client wrapper only decides whether to show them.
 */
export function HideOnAdmin({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (isAppShellPath(pathname)) return null;
  return <>{children}</>;
}

/** Renders its children (the analytics scripts) everywhere except secret-link pages. */
export function HideOnPrivateLinks({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (isPrivateLinkPath(pathname)) return null;
  return <>{children}</>;
}
