"use client";

import { usePathname } from "next/navigation";
import { canonicalPath } from "@/lib/ui-v2";
import { QuoteButton } from "./QuoteButton";

/**
 * The header's quote button: the one sun-yellow button on a screen. On the
 * quote page itself it steps aside, because there the yellow button is the
 * form's own Next and Send.
 */
export function HeaderQuoteButton() {
  const pathname = canonicalPath(usePathname() ?? "/");
  if (pathname === "/quote") return null;
  return <QuoteButton label="Free quote" className="px-4" />;
}
