"use client";

import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/lib/site";
import { cn, formatPhone } from "@/lib/utils";

const AURORA_ORIGIN = "https://aurorasuite.ca";
const AURORA_SRC = `${AURORA_ORIGIN}/lead-form/114?signature=c4498657b1ef01bfdc9b5533b8570c45125c92fd8273b7d0ec1cc3555cbbb835`;

declare global {
  interface Window {
    __pvsAuroraForm?: { ready: boolean; height: number };
  }
}

/**
 * Runs while the HTML is parsed, so it is listening before the iframe after it
 * can load. React's own listener only attaches once the page has hydrated,
 * which on a slow phone can be after the form has already reported in. Without
 * this the call-us line below could be left sitting over a working form.
 */
const EARLY_LISTENER = `(function(w){if(w.__pvsAuroraForm)return;var s=w.__pvsAuroraForm={ready:false,height:0};w.addEventListener("message",function(e){var d=e.data;if(e.origin!=="${AURORA_ORIGIN}"||!d||d.type!=="AS_FORM_HEIGHT"||typeof d.height!=="number")return;s.ready=true;s.height=d.height})})(window);`;

/**
 * Aurora Suite lead form, the single source of truth for lead capture
 * across the entire site. The iframe self-reports its rendered height via
 * window.postMessage; we resize on each message so the iframe is never
 * internally scrollable.
 *
 * The wrapper exposes id="quote-form" so any in-page CTA can deep-link to it
 * with href="#quote-form" and the browser will scroll into view.
 *
 * Notes:
 * - Aurora's URL is HMAC-signed. Do NOT append extra query params.
 * - The original public snippet listened to messages from any origin. We
 *   restrict to https://aurorasuite.ca so a malicious iframe elsewhere on
 *   the page can't spoof AS_FORM_HEIGHT and resize this iframe.
 * - Until the form reports in, a call-us line sits over the top of the empty
 *   box, so a slow or blocked form is never a blank space. The iframe's own
 *   load event is no use for this: browsers fire it for an error page too.
 *   The first AS_FORM_HEIGHT message is the proof the form really rendered.
 *   The line is positioned over the box, so removing it shifts nothing, and
 *   only its button takes taps. It stays hidden for the first four seconds
 *   (the form-fallback rule in globals.css), so a form that loads normally
 *   never shows it.
 */
export function AuroraLeadForm({
  id = "quote-form",
  eager = false,
  className,
}: {
  id?: string;
  /** Load immediately. Use for above-the-fold placements like the hero. */
  eager?: boolean;
  className?: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [formReady, setFormReady] = useState(false);

  useEffect(() => {
    function onHeight(height: number) {
      setFormReady(true);
      const iframe = iframeRef.current;
      if (!iframe) return;
      iframe.style.height = `${Math.max(500, height)}px`;
    }
    function onMessage(event: MessageEvent) {
      if (event.origin !== AURORA_ORIGIN) return;
      const data = event.data;
      if (!data || data.type !== "AS_FORM_HEIGHT") return;
      if (typeof data.height !== "number") return;
      onHeight(data.height);
    }
    // The form may have reported in before this effect ran (see EARLY_LISTENER).
    const early = window.__pvsAuroraForm;
    if (early?.ready) onHeight(early.height);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      // The next form to mount (client-side navigation) starts unproven.
      if (window.__pvsAuroraForm) window.__pvsAuroraForm.ready = false;
    };
  }, []);

  return (
    <div
      id={id}
      className={cn(
        "relative mx-auto w-full max-w-[750px] min-h-[500px] scroll-mt-24",
        className
      )}
    >
      <script dangerouslySetInnerHTML={{ __html: EARLY_LISTENER }} />
      {!formReady && (
        <div className="form-fallback pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-4 px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Form not loading? Call us and we will take your request by phone.
          </p>
          <Button asChild variant="outline" size="lg" className="pointer-events-auto">
            <a href={`tel:${formatPhone(siteConfig.phone)}`}>
              <Phone className="h-4 w-4" />
              {siteConfig.phoneDisplay}
            </a>
          </Button>
        </div>
      )}
      <iframe
        ref={iframeRef}
        src={AURORA_SRC}
        title="Request a Quote, Prestige View Services"
        loading={eager ? "eager" : "lazy"}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="clipboard-write; autoplay; encrypted-media"
        className="block w-full border-0 bg-transparent rounded-xl max-md:rounded-[10px] transition-[height] duration-300 ease-in-out"
        style={{ height: 600 }}
      />
    </div>
  );
}
