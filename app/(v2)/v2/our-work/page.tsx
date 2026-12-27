import type { Metadata } from "next";
import { OUR_WORK_METADATA } from "@/lib/photos/our-work-meta";
import { OurWorkScreen } from "./OurWorkScreen";

/**
 * "Our work" in the new design: every cleared photo, by service, with the
 * true before and after pairs first.
 *
 * The same title, description and canonical as the old /our-work page (a
 * test keeps them in step). The old page has no JSON-LD, so none is added.
 * No `robots` here: the preview layout sets it. Static: no cookies, headers
 * or searchParams.
 */
export const metadata: Metadata = {
  title: OUR_WORK_METADATA.title,
  description: OUR_WORK_METADATA.description,
  alternates: { canonical: OUR_WORK_METADATA.alternates.canonical },
};

export default function OurWorkV2Page() {
  return <OurWorkScreen />;
}
