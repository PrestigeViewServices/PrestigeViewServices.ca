/**
 * The snow passes page's words, copied by script from the current page
 * (app/winter-packages/page.tsx), which does not export them.
 * tests/v2-site.test.ts compares each list here with that file, character for
 * character, so the two cannot drift apart. Do not edit by hand: change the
 * current page and copy again.
 */
import { SNOW_EQUIPMENT_SUMMARY } from "@/lib/content/snow-coverage";

export const WINTER_HOW_IT_WORKS = [
  {
    title: "Pick your package",
    body: "Four seasonal passes, from a single pass after the storm to white-glove Platinum. Choose the one that matches how proactive you want us to be.",
  },
  {
    title: "Save it and send it",
    body: "Keep a card of exactly what you picked on your phone, then send your quote request in one tap. Nothing gets lost in translation.",
  },
  {
    title: "We confirm your spot",
    body: "We confirm your place on the route and stake your markers. After that, storms trigger us automatically all winter.",
  },
];

export const WINTER_TRUST_STRIP: readonly string[] = ["Military and veterans always save 10%", "Auto-dispatch, no calling needed", "Live tracking in your portal", "Tractors on every route"];

export const WINTER_PROOF = [
  {
    title: "Local and accountable",
    body: "Owned and run out of Petawawa. The person who answers the phone is the person responsible for your route.",
  },
  {
    title: "Capped routes",
    body: "We limit spots on every route so the machine is never far away mid-storm. When a route is full, it closes.",
  },
  {
    title: "Fully insured",
    body: "$2M commercial general liability on every property we touch. Certificate on request.",
  },
];

export const WINTER_FAQS = [
  {
    q: "When does service start?",
    a: "Passes run for the whole winter season. We stake driveway markers before freeze-up, usually through late October and November, and coverage begins with the first snowfall that hits your package's trigger depth. Routes are capped and they fill before the first storm. Joining after the season has started? Ask us, and we will tell you straight whether your route still has room.",
  },
  {
    q: "What counts as a storm, and what triggers a visit?",
    a: "Your package sets the trigger depth. Platinum moves at 3 cm, Silver and Gold at 5 cm, and Bronze runs one pass once the snow has stopped. We watch accumulation on your route, so when it crosses your threshold your driveway is already on the run. You never phone it in.",
  },
  {
    q: "What if it snows overnight?",
    a: "That is the normal case, and it is what the tiers are built around. Gold and Platinum include a night pass and a day pass, so you are cleared both ways: open for the early departure and open again after the storm finishes. Silver and Bronze are cleared within their stated window.",
  },
  {
    q: "How do I know when my driveway has been cleared?",
    a: "Silver, Gold, and Platinum passes include an account in our customer portal, where you can watch the operator on a live map while the storm is on. Gold and Platinum also get a notification the moment each pass is finished, backed by a time-stamped photo saved to their season-long visit history. Check from work, from vacation, or from bed before the morning drive. You never have to wonder.",
  },
  {
    q: "Do I need to be home?",
    a: "No. Once your markers are staked, the operator knows your edges even in a whiteout. Just leave the driveway clear of vehicles where you can, and tell us anything we should know, gate codes, dogs, or a spot you would rather we did not push snow onto.",
  },
  {
    q: "How do seasonal passes get billed?",
    a: `One seasonal rate for the whole winter, with no per-storm invoices and no surprise bills after a heavy storm. We quote your property first, then confirm your payment details, and on Silver and up your quote, invoices, and payments all live in your customer portal. Nothing is collected when you send a quote request.`,
  },
  {
    q: "Can I upgrade mid-season?",
    a: "Yes, as long as the tier you want still has room on your route. We prorate the difference for the rest of the season. Downgrades wait until the following winter so the routing stays stable for everyone else on the run.",
  },
  {
    q: "Do you do walkways and steps?",
    a: "Yes, as a pass pack you add to any driveway package. One pass is one shovelling visit covering your walkway, porch, and back deck. Buy 10, 25, or 50 visits and we draw from the pack all winter. Big storms often use two, and you can top up anytime.",
  },
  {
    q: "What areas exactly do you cover?",
    a: "Snow routes run in Petawawa, our home base, and in Pembroke. Spots on each route are capped so response times hold through a storm. We do not offer snow removal in other towns. Lawn care is also Petawawa and Pembroke only; window, gutter and exterior work covers Deep River and Chalk River too.",
  },
  {
    q: "What equipment will clear my driveway?",
    a: `A tractor. ${SNOW_EQUIPMENT_SUMMARY} Tractors handle tight driveways cleanly, and tractor-mounted blowers throw snow clear of the driveway instead of banking it across your lawn.`,
  },
  {
    q: "How much does a seasonal pass cost?",
    a: `Every property is quoted individually, because driveway size, slope, and walkways all change the work. Pick a package above to see its estimated range, then send a quote request and we confirm your official price within 24 hours. Nothing is collected today.`,
  },
  {
    q: "Do military members get a discount on snow passes?",
    a: "Yes. Serving members, veterans, military families, and first responders get 10% off, and it applies to every service we offer. Tick the box on the quote form, or just mention your service when you call.",
  },
];
