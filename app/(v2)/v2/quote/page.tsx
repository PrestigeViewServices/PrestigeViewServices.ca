import { cookies } from "next/headers";
import { Phone } from "lucide-react";
import { metadata as currentQuoteMetadata } from "@/app/quote/page";
import { LeadForm } from "@/components/lead-form";
import { Section } from "@/components/ui2";
import { CopyList } from "@/components/v2/quote/CopyList";
import { QuoteFlow } from "@/components/v2/quote/QuoteFlow";
import { siteConfig } from "@/lib/site";
import { UI_V2_COOKIE, previewSecret, verifyPreviewToken } from "@/lib/ui-v2";
import { HOURS_PLAIN, INSURED, VETERAN_LINE, telHref } from "@/lib/v2/brand";
import { jobsFor, parseParts } from "@/lib/v2/house-parts";
import { preselectForSlug } from "@/lib/v2/quote-flow";
import { requestsMode } from "@/lib/v2/requests-mode";
import { seasonFor } from "@/lib/v2/season";

/**
 * The new quote page. Shown at "/quote" on a preview device; built at /v2/quote.
 *
 * WHERE A REQUEST GOES IS NOT CHANGED BY THIS PAGE.
 * - Requests run from the CRM: the guided form posts to /api/crm/request,
 *   the same address, fields, checks, spam trap and owner alert as the
 *   current form (components/crm-public/request-form.tsx).
 * - Requests run through Aurora (the default): visitors get the SAME Aurora
 *   form as today, unchanged. Aurora is another company's signed page and
 *   cannot be fed answers, so the guided form is not offered to visitors.
 *   A preview device also sees the guided form in practice mode, clearly
 *   marked, where Send posts nothing.
 *
 * Title, description and canonical address are the current quote page's own,
 * imported. Rendered on request, like the current page.
 */
export const dynamic = "force-dynamic";
export const metadata = currentQuoteMetadata;

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function V2QuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, jar, mode] = await Promise.all([searchParams, cookies(), requestsMode()]);
  const season = seasonFor();
  const query = { service: one(params.service), parts: one(params.parts) };
  const isPreview = await verifyPreviewToken(jar.get(UI_V2_COOKIE)?.value, previewSecret());

  // For the Aurora form: the visitor's list in plain words, to paste in.
  const asked = preselectForSlug(query.service);
  const listLines = [...jobsFor(parseParts(query.parts), season), ...(asked?.askedFor ? [asked.askedFor] : asked ? [asked.option] : [])];

  return (
    <Section narrow={false} className="!pt-10">
      <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-pvs-text-strong sm:text-5xl">Request a quote</h1>
      <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">
        Fully insured. Local to the Ottawa Valley. We respond within one business day, no pressure, no surprise fees.
      </p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12">
        <div className="min-w-0">
          {mode === "crm" ? (
            <QuoteFlow season={season} query={query} mode="live" />
          ) : (
            <div className="flex flex-col gap-8">
              {isPreview ? (
                <div>
                  <p className="mb-4 rounded-xl border border-pvs-sun bg-pvs-navy-900 px-4 py-3 text-sm text-pvs-text-body">
                    <strong className="text-pvs-sun">Preview only.</strong> This guided form is not switched on for visitors, because requests
                    still go through the Aurora form below. Try it freely: pressing Send here sends nothing.
                  </p>
                  <QuoteFlow season={season} query={query} mode="practice" />
                </div>
              ) : null}
              <div data-testid="current-form">
                {isPreview ? <h2 className="mb-4 text-xl font-bold text-pvs-text-strong">The form visitors use today</h2> : null}
                <CopyList lines={listLines} />
                <div className={listLines.length ? "mt-6" : undefined}>
                  <LeadForm />
                </div>
              </div>
            </div>
          )}
        </div>

        <aside className="min-w-0" aria-label="Other ways to reach us">
          <h2 className="text-lg font-bold text-pvs-text-strong">Prefer to talk?</h2>
          <a href={telHref()} className="pvs-press mt-2 inline-flex min-h-12 items-center gap-2 rounded-lg text-xl font-bold text-pvs-text-strong">
            <Phone aria-hidden className="h-5 w-5 text-pvs-sky" />
            {siteConfig.phoneDisplay}
          </a>
          <p>
            <a href={`mailto:${siteConfig.email}`} className="inline-flex min-h-12 items-center break-all text-pvs-sky underline underline-offset-4">
              {siteConfig.email}
            </a>
          </p>
          <p className="text-sm text-pvs-text-muted">{HOURS_PLAIN}</p>
          <p className="mt-1 text-sm text-pvs-text-muted">{siteConfig.hoursNote}</p>

          <h2 className="mt-8 text-lg font-bold text-pvs-text-strong">What happens next</h2>
          <ol className="mt-2 flex list-inside list-decimal flex-col gap-2 text-pvs-text-body">
            <li>We review your request within one business day.</li>
            <li>A team lead calls or emails to confirm scope and timing.</li>
            <li>You get a clear, written quote, no surprise fees.</li>
          </ol>
          <ul className="mt-6 flex flex-col gap-1 text-sm font-semibold text-pvs-text-strong">
            <li>{VETERAN_LINE}</li>
            <li>{INSURED}</li>
          </ul>
        </aside>
      </div>
    </Section>
  );
}
