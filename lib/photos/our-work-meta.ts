/**
 * Title, description and canonical for the new "Our work" page: the same
 * values as the old page (app/our-work/page.tsx), so search engines see one
 * page. tests/photos-manifest.test.ts fails if the two drift apart.
 *
 * The old index page has no JSON-LD, so the new one adds none.
 */
export const OUR_WORK_METADATA = {
  title: "Our Work, Recent Jobs Across the Ottawa Valley",
  description:
    "See real before/after photos from Prestige View Services jobs across Petawawa, Pembroke, and the Ottawa Valley, window cleaning, lawn care, snow removal, and more.",
  alternates: { canonical: "/our-work" },
} as const;
