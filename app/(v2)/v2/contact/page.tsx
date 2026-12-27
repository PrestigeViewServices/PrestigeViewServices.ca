import { metadata as currentMetadata } from "@/app/contact/page";
import { LeadForm } from "@/components/lead-form";
import { Section } from "@/components/ui2";
import { PageIntro } from "@/components/v2/PageIntro";
import { SitePhoto } from "@/components/v2/photos";
import { siteConfig } from "@/lib/site";
import { HOURS_PLAIN, SERVICE_AREA_PLAIN, telHref } from "@/lib/v2/brand";

/**
 * Contact, new design. Shown at "/contact" on a preview device.
 * Metadata is the current page's own, imported. Static, like the current page.
 *
 * The callback form is the current site's own form component, untouched
 * (components/lead-form.tsx), with the same id. A request made here goes
 * exactly where it goes today.
 */
export const metadata = currentMetadata;

const row = "flex flex-col border-b border-pvs-navy-700 py-4";
const label = "text-sm font-bold uppercase tracking-wide text-pvs-text-muted";
const value = "font-semibold text-pvs-text-strong";

export default function V2ContactPage() {
  return (
    <>
      <PageIntro title="Get in touch">Reach us by phone, email, or send your details below, we&apos;ll be in touch within one business day.</PageIntro>
      <Section>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <dl className="border-t border-pvs-navy-700">
              <div className={row}>
                <dt className={label}>Phone</dt>
                <dd>
                  <a href={telHref()} className="inline-flex min-h-12 items-center text-xl font-bold text-pvs-text-strong underline-offset-4 hover:underline">
                    {siteConfig.phoneDisplay}
                  </a>
                </dd>
              </div>
              <div className={row}>
                <dt className={label}>Email</dt>
                <dd>
                  <a href={`mailto:${siteConfig.email}`} className="inline-flex min-h-12 items-center break-all font-semibold text-pvs-sky underline underline-offset-4">
                    {siteConfig.email}
                  </a>
                </dd>
              </div>
              <div className={row}>
                <dt className={label}>Address</dt>
                <dd className={value}>{`${siteConfig.address.streetAddress}, ${siteConfig.address.locality}, ${siteConfig.address.region}`}</dd>
              </div>
              <div className={row}>
                <dt className={label}>Service area</dt>
                <dd className={value}>{SERVICE_AREA_PLAIN}</dd>
              </div>
              <div className={row}>
                <dt className={label}>Hours</dt>
                <dd className={value}>{HOURS_PLAIN}</dd>
                <dd className="mt-1 text-sm text-pvs-text-muted">{siteConfig.hoursNote}</dd>
              </div>
            </dl>
            <SitePhoto photo="windowLadder" shape="mt-6 aspect-[4/3]" focus="object-[50%_38%]" sizes="(min-width: 1024px) 352px, 100vw" />
          </div>
          <div className="min-w-0">
            <h2 className="mb-4 text-xl font-bold text-pvs-text-strong">Request a callback</h2>
            <LeadForm id="callback-form" />
          </div>
        </div>
      </Section>
    </>
  );
}
