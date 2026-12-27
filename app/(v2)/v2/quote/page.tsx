import type { Metadata } from "next";
import { Card, Section, Stack } from "@/components/ui2";
import { siteConfig } from "@/lib/site";
import { formatPhone } from "@/lib/utils";

/**
 * Quote page of the new design: a STUB with NO form. It sends nothing and
 * creates no lead. The redesign agent replaces this file and reuses the
 * current lead form's plumbing. `canonical` is the real address ("/quote").
 */
export const metadata: Metadata = {
  title: "Free quote (new design preview)",
  alternates: { canonical: "/quote" },
};

export default function V2QuotePage() {
  return (
    <Section narrow>
      <Stack gap={6}>
        <h1 className="text-[32px] font-bold leading-tight text-pvs-text-strong">Get a free quote</h1>
        <Card>
          <p className="text-pvs-text-body">
            The new quote form is being built. Nothing can be sent from this page yet.
          </p>
          <p className="mt-2 text-pvs-text-body">
            To ask for a quote today, call{" "}
            <a
              href={`tel:${formatPhone(siteConfig.phone)}`}
              className="inline-flex min-h-12 items-center font-semibold text-pvs-sun underline underline-offset-4"
            >
              {siteConfig.phoneDisplay}
            </a>
            .
          </p>
        </Card>
      </Stack>
    </Section>
  );
}
