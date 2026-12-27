"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PhotoService } from "@/lib/photos/manifest";
import { PHOTO_CTA_LABEL, quoteHref, trackQuoteClick, type QuoteClick } from "@/lib/photos/quote";
import { BUTTON_QUIET, FEEDBACK, FOCUS, TEXT_BODY } from "./ui";

export type PhotoCtaProps = {
  service: PhotoService | null;
  /** Photo or pair id, for the analytics event. */
  id: string;
  from: QuoteClick["from"];
  /** "button": a 48 px button (pairs, reveals, the viewer). "link": a quiet text link (gallery tiles). */
  look?: "button" | "link";
  /** Named service for screen readers, e.g. "Gutter cleaning". */
  serviceLabel?: string;
  className?: string;
};

/**
 * "Get this done at my home": a link to the quote page with the photo's
 * service in the address. It creates nothing by itself.
 */
export function PhotoCta({ service, id, from, look = "button", serviceLabel, className }: PhotoCtaProps) {
  return (
    <Link
      href={quoteHref(service)}
      onClick={() => trackQuoteClick({ service, from, id })}
      aria-label={serviceLabel ? `${PHOTO_CTA_LABEL}: ${serviceLabel}` : undefined}
      data-photo-cta={id}
      className={cn(
        look === "button"
          ? BUTTON_QUIET
          : cn(
              "inline-flex min-h-12 items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline",
              TEXT_BODY,
              FEEDBACK,
              FOCUS
            ),
        className
      )}
    >
      <span>{PHOTO_CTA_LABEL}</span>
      <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
    </Link>
  );
}
