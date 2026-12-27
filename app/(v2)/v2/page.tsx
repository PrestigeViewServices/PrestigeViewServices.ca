import type { Metadata } from "next";
import Link from "next/link";
import { Card, Section, Stack } from "@/components/ui2";
import { siteConfig } from "@/lib/site";

/**
 * Home page of the new design: a STUB. The redesign agent replaces this
 * file. Keep the address handling as it is: `canonical` is the real address
 * ("/"), never "/v2".
 */
export const metadata: Metadata = {
  title: { absolute: `${siteConfig.name} (new design preview)` },
  alternates: { canonical: "/" },
};

export default function V2HomePage() {
  return (
    <Section>
      <Stack gap={6}>
        <h1 className="text-[32px] font-bold leading-tight text-pvs-text-strong">{siteConfig.name}</h1>
        <p className="max-w-2xl text-lg text-pvs-text-body">
          The new home page is being built. This is a placeholder so the new header, footer and
          building blocks can be checked on a real screen.
        </p>
        <Card className="max-w-2xl">
          <p className="text-pvs-text-body">
            Only devices with the preview turned on can see this. Customers still see the current site.
          </p>
          <p className="mt-2">
            <Link
              href="/v2/kit"
              className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4"
            >
              See the building blocks
            </Link>
          </p>
        </Card>
      </Stack>
    </Section>
  );
}
