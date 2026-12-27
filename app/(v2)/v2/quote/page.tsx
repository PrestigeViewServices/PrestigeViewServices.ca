import { Phone } from "lucide-react";
import { metadata as currentQuoteMetadata } from "@/app/quote/page";
import { LeadForm } from "@/components/lead-form";
import { Section } from "@/components/ui2";
import { QuoteFlow } from "@/components/v2/quote/QuoteFlow";
import { siteConfig } from "@/lib/site";
import { HOURS_PLAIN, INSURED, VETERAN_LINE, telHref } from "@/lib/v2/brand";
import { seasonFor } from "@/lib/v2/season";

/**
 * The new quote page. Shown at "/quote" on a preview device; built at /v2/quote.
 *
 * WHERE A REQUEST GOES IS NOT CHANGED BY THIS PAGE. A request is sent only
 * from the site's own request form (components/lead-form.tsx, the Aurora
 * form), which is on this page for every visitor, unchanged, exactly as on the
 * current quote page. It is the only thing here that can send anything.
 *
 * The guided questions above it are a preparation step. The Aurora form is
 * another company's signed page in a frame and takes no answers from this
 * site (its embed has one fixed address and reports only its height), so the
 * questions end by handing the visitor a short written request to paste into
 * the form's message box. They ask for no name, number, email or address, and
 * they send nothing. A visitor can skip them: "Skip to the request form".
 *
 * Title, description and canonical address are the current quote page's own,
 * imported. Rendered on request, like the current page.
 */
export const dynamic = "force-dynamic";
export const metadata = currentQuoteMetadata;

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function V2QuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const season = seasonFor();
  const query = { service: one(params.service), parts: one(params.parts) };

  return (
    <Section narrow={false} className="!pt-10">
      <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-pvs-text-strong sm:text-5xl">Request a quote</h1>
      <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">
        Fully insured. Local to the Ottawa Valley. We respond within one business day, no pressure, no surprise fees.
      </p>
      <p className="mt-2">
        <a href="#send" className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft" data-testid="skip-to-form">
          Skip to the request form
        </a>
      </p>

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12">
        <div className="min-w-0">
          <h2 className="mb-1 text-xl font-bold text-pvs-text-strong">1. Tell us what you need</h2>
          <p className="mb-4 text-pvs-text-muted">Four quick questions. We turn your answers into a written request you can paste into the form.</p>
          <QuoteFlow season={season} query={query} formId="send" />

          <div id="send" className="mt-10 scroll-mt-28" data-testid="current-form">
            <h2 className="mb-1 text-xl font-bold text-pvs-text-strong">2. Send your request</h2>
            <p className="mb-4 text-pvs-text-muted">This is the form that reaches us. Paste your written request into its message box, or just fill it in.</p>
            <LeadForm />
          </div>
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
