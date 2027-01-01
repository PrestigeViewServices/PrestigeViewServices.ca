/**
 * The About page's words, copied from the current page (app/about/page.tsx)
 * so the new design says exactly what the site already says.
 * tests/v2-site.test.ts compares each line with that file.
 */
export const ABOUT_TITLE = "Property Care, Modernized for the Ottawa Valley";

/** Follows the company name in the opening line. */
export const ABOUT_INTRO_AFTER_NAME =
  "was built around a simple idea: homeowners want their property looked after by people they trust, on a schedule they don't have to think about. That's what we do, year-round.";

export const ABOUT_STORY: readonly string[] = [
  "We're a veteran-operated property care company based in Petawawa, Ontario. PVS started with a squeegee, a ladder, and a simple idea: do the unglamorous work so well that the neighbours notice. They noticed.",
  "Today our crews handle windows, siding and gutters in Petawawa, Pembroke, Deep River and Chalk River, and snow removal and lawn care in Petawawa and Pembroke. Same faces, same standard, season after season.",
];

export const ABOUT_PROMISE = {
  before: "Our promise never changes, whether it's a spring shine-up or a February storm at 5 a.m.:",
  strong: "show up, do it right, send a photo when it's done.",
  after: "That's the PVS difference.",
};

export const ABOUT_VALUES: readonly { title: string; body: string }[] = [
  { title: "Local to the Ottawa Valley", body: "Owned and run by neighbours. Crews you recognize, on roads we drive every day." },
  { title: "Insured & Professional", body: "Liability coverage on every job, uniformed crews, and transparent quotes, no surprises." },
  { title: "Satisfaction Guarantee", body: "If something isn't right, we come back. Your trust is the whole point of this business." },
  { title: "One Account, Every Season", body: "Lawn, exterior, and snow, coordinated under one team, one point of contact, one bill." },
];

export const ABOUT_SAM = {
  kicker: "The Hardest Working Beaver in the Valley",
  title: "Meet Sam",
  before:
    "Sam is our mascot, safety officer, and unofficial morale department. A beaver was the obvious choice: nobody in Canada works harder on a property, and nobody is prouder of the result. You'll spot him around the site sharing pro tips, running the",
  plannerLabel: "seasonal planner",
  between: ", and occasionally guarding the",
  guidesLabel: "tips & guides",
};
