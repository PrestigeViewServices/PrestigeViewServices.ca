"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/lib/site";
import { formatPhone } from "@/lib/utils";

/**
 * Shown when a page fails on our side (most often: the database could not be
 * reached). A visitor who hits this was about to ask for something, so the
 * page gives them the phone number first: the request must not die here.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("[page error]", error.digest ?? error.name);
  }, [error]);

  return (
    <section className="container-max py-24 sm:py-28 text-center">
      <p className="eyebrow text-primary justify-center mb-3">Something went wrong</p>
      <h1 className="heading-section">That page did not load.</h1>
      <p className="mt-4 text-muted-foreground max-w-md mx-auto leading-relaxed">
        The problem is on our side, not yours. Call us and we will take your request by phone, or try the page again.
      </p>
      <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
        <Button asChild size="lg">
          <a href={`tel:${formatPhone(siteConfig.phone)}`}>Call {siteConfig.phoneDisplay}</a>
        </Button>
        <Button size="lg" variant="outline" onClick={() => reset()}>
          Try again
        </Button>
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-foreground">
          Back to home
        </Link>
        <Link href="/quote" className="hover:text-foreground">
          Get a free quote
        </Link>
      </div>
    </section>
  );
}
