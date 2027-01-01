/**
 * What a customer needs to decide, one entry per service: is this for me,
 * what is not part of it, what moves the price, and when to book.
 *
 * Every service has an entry (tests/service-pages.test.ts). Only facts that
 * are already on the site or that the owner gave us. No prices, guarantees or
 * promises are added here. No internal division names. No em dashes.
 */
export type ServiceDetails = {
  /** Headline of the "is this for you" section. Written for this service only. */
  problem: string;
  /** "Good fit if" lines. */
  fit: string[];
  /** Things people expect that are not part of it, and where they belong. */
  notIncluded: string[];
  /** What makes a quote go up or down. */
  priceFactors: string[];
  /** Short answer for the hero, e.g. "Spring and fall". */
  bestTime: string;
  /** The longer answer. */
  timing: string;
};

export const serviceDetails: Record<string, ServiceDetails> = {
  "lawn-mowing": {
    problem: "The grass does not wait for your weekend",
    fit: [
      "You want the lawn done every week or every two weeks without thinking about it",
      "You are away for work or on tasking and the yard still has to look lived in",
      "You own a rental and need the grass kept in shape",
    ],
    notIncluded: [
      "Aeration, overseeding and dethatching, booked as their own visits",
      "Hedge and shrub trimming",
      "Spring and fall cleanups, which take more than a regular mow",
    ],
    priceFactors: [
      "Size of the lawn",
      "Weekly or bi-weekly visits",
      "How much trimming there is around beds, fences and trees",
      "Slopes, gates and tight spots that rule out the bigger mower",
    ],
    bestTime: "Book by early spring",
    timing:
      "Growth is fastest in May and June, so the best time to get on a route is before the first cut. Ask in winter or early spring and your yard is on the list when the grass wakes up.",
  },
  "landscaping-services": {
    problem: "Too big for a Saturday, too small for a design firm",
    fit: [
      "Your beds have lost their edge and the mulch has gone grey",
      "A walkway or patio has heaved, sunk or shifted",
      "You want new plants that will still be alive next spring",
    ],
    notIncluded: [
      "Full yard redesigns, which belong with a design-build contractor",
      "Design drawings. You get a one-page written scope instead",
      "Ongoing weeding and edging, unless you add the beds to a lawn plan",
    ],
    priceFactors: [
      "Size of the beds or the paved area",
      "What has to come out first, and how far it has to be carried",
      "Materials: mulch, soil, plants, pavers, base stone",
      "Whether pavers are being re-set or built new from the base up",
    ],
    bestTime: "Late spring to fall",
    timing:
      "Beds and planting do best once the ground has thawed and again in early fall, when it is cooler. Paver work needs ground that is not frozen. Winter is a good time to send photos and settle the scope.",
  },
  "hedge-trimming": {
    problem: "One shaggy hedge makes the whole yard look tired",
    fit: [
      "Your cedars are creeping over the driveway or the neighbour's fence",
      "The top is out of reach from a stepladder",
      "Shrubs have been let go for a few years and you are not sure how hard to cut",
    ],
    notIncluded: [
      "Tree work that needs a chainsaw at height. That is a job for an arborist",
      "Stump and root removal, unless it is written into your quote",
      "A full recovery in one visit when a hedge is badly overgrown. That takes stages",
    ],
    priceFactors: [
      "Length and height of the hedge",
      "How many sides and tops we can reach",
      "How overgrown it is",
      "How much there is to rake up and haul away",
    ],
    bestTime: "Late spring or mid-summer",
    timing:
      "Cedars are best trimmed in late spring or mid-summer. Lilacs and other spring bloomers are cut right after they flower, so you keep next year's blooms.",
  },
  "spring-cleanup": {
    problem: "The snow is gone. The mess it hid is not",
    fit: [
      "Leaves, branches and road grit are sitting on the lawn",
      "The beds need a clean edge before anything grows",
      "You want the yard ready for its first proper mow",
    ],
    notIncluded: [
      "Aeration, overseeding and dethatching, which are easy to add in the same season",
      "Gutter cleaning, quoted separately",
      "New mulch and plants. See our landscaping projects",
    ],
    priceFactors: [
      "Size of the yard and beds",
      "How many trees you have, and whether last fall's leaves were cleared",
      "Fallen branches and storm damage",
      "How much has to be hauled away",
    ],
    bestTime: "Mid-April to early May",
    timing:
      "We start once the ground has thawed and firmed up, usually mid-April to early May in Petawawa and Pembroke. Everyone calls the same week the snow goes, so ask early.",
  },
  "fall-cleanup": {
    problem: "Leaves left under the snow come back as dead grass",
    fit: [
      "You have mature trees and more leaves than weekends",
      "You want the beds cut back and the lawn short before the snow",
      "You would like the gutters done around the same time",
    ],
    notIncluded: [
      "Gutter cleaning, which you can add to the same visit",
      "Driveway staking, which comes with a snow contract",
      "Tree removal and pruning at height",
    ],
    priceFactors: [
      "Size of the yard and beds",
      "How many trees drop leaves on it",
      "One cleanup, or a second pass for late droppers",
      "How much has to be hauled away",
    ],
    bestTime: "Late October to November",
    timing:
      "The sweet spot is after most of the leaves are down and before the first snow that stays, usually late October into November. Reserve in September or early October.",
  },
  aeration: {
    problem: "Water pools, grass thins, and the ground feels like a parking lot",
    fit: [
      "Kids, pets or cars have packed the soil down",
      "Water runs off or sits on the lawn instead of soaking in",
      "You plan to overseed and want the seed to take",
    ],
    notIncluded: [
      "Grass seed. Add overseeding and we do both on one visit",
      "Dethatching, a different job for a different problem",
      "Marking private lines. Please tell us about sprinkler heads and buried wires",
    ],
    priceFactors: [
      "Size of the lawn",
      "Gates, slopes and how easily the machine gets in",
      "One pass, or extra passes where the soil is badly packed",
      "Whether you add overseeding",
    ],
    bestTime: "Spring or early fall",
    timing:
      "Aerate while the grass is growing, so the holes heal quickly. Early fall is often the best window in the Ottawa Valley, and spring works well too. Avoid the heat of mid-summer.",
  },
  dethatching: {
    problem: "A spongy brown layer is keeping water from your grass",
    fit: [
      "The lawn feels springy underfoot",
      "You can see a mat of dead grass when you part the blades",
      "You water and feed it and nothing seems to get through",
    ],
    notIncluded: [
      "Grass seed. Overseeding right after is a good idea, and quoted with it",
      "Aeration, which fixes packed soil rather than thatch",
      "An instant green lawn. It looks rough for a little while before it fills in",
    ],
    priceFactors: [
      "Size of the lawn",
      "How thick the thatch is",
      "How much debris has to be raked up and taken away",
      "Whether you add overseeding",
    ],
    bestTime: "Early spring or early fall",
    timing:
      "Early spring, before the first big push of growth, or early fall. The lawn needs cool weather and time to recover, so we stay away from mid-summer.",
  },
  overseeding: {
    problem: "Bare patches fill with weeds if grass does not get there first",
    fit: [
      "The lawn is thin, patchy or worn along the paths people walk",
      "Grubs, dogs or a hard winter left bare spots",
      "You want a thicker lawn without starting over with sod",
    ],
    notIncluded: [
      "Watering. We leave you a simple plan, and the seed depends on it",
      "Aeration, though booking both together gives the seed its best chance",
      "Sod. For a small patch that has to be green right away, ask about sod repair",
    ],
    priceFactors: [
      "Size of the area, whole lawn or patches",
      "How much seed the thin spots need",
      "How much prep the soil needs first",
      "Whether you add aeration",
    ],
    bestTime: "Early fall or spring",
    timing:
      "Seed likes warm soil and cool, damp air, which is what early fall gives us. Spring is the second choice. Expect sprouts in 7 to 14 days and good cover in about 4 to 6 weeks.",
  },
  "property-maintenance": {
    problem: "Five contractors, five bills, and you are still the manager",
    fit: [
      "You want one crew that already knows the property, all year",
      "You own a rental, or you are often away",
      "You are tired of remembering what is due each season",
    ],
    notIncluded: [
      "One-off projects such as interlock or new garden beds, quoted on their own",
      "Snow clearing outside Petawawa and Pembroke",
      "Trade work that needs a licence, such as electrical and plumbing",
    ],
    priceFactors: [
      "Which services you put in the plan",
      "How often we visit",
      "Size of the property and the house",
      "Anything extra each season, like leaves or tall hedges",
    ],
    bestTime: "Any time of year",
    timing:
      "A plan can start in any season. Late winter is ideal, because the spring cleanup, first mow and spring window and gutter visits can all be lined up before the rush.",
  },
  "window-cleaning": {
    problem: "You stopped noticing the film. Your guests have not",
    fit: [
      "Pollen, road dust or hard rain has left a haze on the glass",
      "The upstairs windows have not been touched because of the ladder",
      "You are selling, hosting or just want the light back",
    ],
    notIncluded: [
      "Fog between the panes. That is a failed seal, and no cleaning will reach it",
      "Glass, seal and screen repairs",
      "The gutters and siding around the windows. Both can be added to the visit",
    ],
    priceFactors: [
      "How many windows, and how many panes in each",
      "How many storeys",
      "Outside only, or inside and out",
      "Screens, storm windows and heavy build-up",
    ],
    bestTime: "Spring and fall",
    timing:
      "Twice a year works for most homes: in spring once the pollen has dropped, and in fall once the leaves are down. Ask in winter to be early on the spring list.",
  },
  "gutter-cleaning": {
    problem: "A plugged gutter sends the water to your walls instead",
    fit: [
      "Water spills over the edge when it rains",
      "You have trees near the roof",
      "You had ice along the eaves last winter",
    ],
    notIncluded: [
      "Larger repairs and gutter guards, quoted separately",
      "Roof repairs. We photograph what we see and tell you",
      "Washing the outside of the gutters, which goes with a house wash",
    ],
    priceFactors: [
      "How many storeys",
      "Length of the roofline and number of downspouts",
      "How packed the gutters are",
      "How easily a ladder can be set up around the house",
    ],
    bestTime: "Late fall and early spring",
    timing:
      "The big one is late October or early November, after most leaves have dropped. A second clean in early spring clears what winter left before the first heavy rain.",
  },
  "house-washing": {
    problem: "The green side of the house only gets greener",
    fit: [
      "There is algae on the shaded side of the siding",
      "The soffits have gone grey or are spotted with dirt",
      "You are about to sell, paint or have people over",
    ],
    notIncluded: [
      "Driveways, walkways and patios. That is pressure washing",
      "A full window cleaning, which is best booked for right after",
      "Paint, caulking and siding repairs",
    ],
    priceFactors: [
      "How many storeys",
      "Size of the house and type of siding",
      "How much algae there is",
      "Plants, decks and fences to work around",
    ],
    bestTime: "Late spring to early fall",
    timing:
      "Any time from late spring to early fall, once the risk of frost has passed. Late spring is popular because it takes winter and pollen off in one go.",
  },
  "pressure-washing": {
    problem: "That is not the colour your driveway used to be",
    fit: [
      "The driveway or walkway is stained, mossy or grey",
      "The deck or steps are slippery when wet",
      "You want the patio ready for summer",
    ],
    notIncluded: [
      "House siding, which gets a gentle soft wash instead",
      "Staining, sealing or painting afterwards",
      "Fixing cracked concrete. See our landscaping projects for pavers",
    ],
    priceFactors: [
      "Size of the area",
      "What it is made of: concrete, interlock, wood or composite",
      "Oil, rust and moss that need extra time",
      "Furniture and planters that have to be moved",
    ],
    bestTime: "Late spring to early fall",
    timing:
      "From late spring, once the nights stay above freezing, to early fall. If you plan to stain a deck, have it washed first and give the wood time to dry.",
  },
  "property-touch-ups": {
    problem: "The small jobs nobody will come out for",
    fit: [
      "You have a short list of little fixes that keep getting put off",
      "You already have us coming for windows, gutters or washing",
      "You are getting a home ready to sell or rent",
    ],
    notIncluded: [
      "Electrical, plumbing and structural work",
      "Large repairs. We will point you to a local trade",
      "Full paint jobs. We touch up, we do not repaint the house",
    ],
    priceFactors: [
      "How many items are on the list",
      "Materials needed",
      "How high up they are and how easy to reach",
      "On its own, or added to another visit",
    ],
    bestTime: "With your spring or fall visit",
    timing:
      "Any dry day works. Most people add their list to a spring or fall window or gutter visit, since the crew and ladders are already there.",
  },
  "junk-removal": {
    problem: "It will not fit in the car, and it will not leave by itself",
    fit: [
      "An old couch, fridge or mattress has to go",
      "A renovation left a pile in the garage or yard",
      "You would rather not lift it, load it or line up at the dump",
    ],
    notIncluded: [
      "Hazardous waste, paint and anything regulated for disposal",
      "Tearing things out. We take what is ready to go",
      "Emptying a whole house or garage. See property cleanouts",
    ],
    priceFactors: [
      "How much space it takes in the trailer",
      "Weight, especially soil, shingles and concrete",
      "Stairs and how far it has to be carried",
      "Disposal fees for certain items",
    ],
    bestTime: "Year-round",
    timing:
      "Any time of year. Same day depends on the route, and next day is almost always possible. Send photos for the fastest quote.",
  },
  "property-cleanouts": {
    problem: "A full house is a lot to face alone",
    fit: [
      "You are handling an estate or helping a parent move",
      "Tenants left things behind",
      "The garage or basement has reached the point of no return",
    ],
    notIncluded: [
      "Hazardous waste, paint and anything regulated for disposal",
      "Deciding what stays. Set aside or label what you are keeping before we start",
      "Washing up afterwards. Pressure washing and windows can be booked next",
    ],
    priceFactors: [
      "How many rooms, and how full they are",
      "Number of trailer loads",
      "Stairs and how far it has to be carried",
      "How much sorting there is between donate, recycle and dispose",
    ],
    bestTime: "Year-round",
    timing:
      "Any time of year. If you have a closing date or a move-out date, tell us when you ask, so we can work back from it.",
  },
  "snow-removal": {
    problem: "Every storm lands before work, never after",
    fit: [
      "You live in Petawawa or Pembroke and need the driveway open",
      "You work shifts, travel or cannot shovel",
      "You want one price for the winter and no phone calls",
    ],
    notIncluded: [
      "Salt. It is a separate add-on, not part of any snow package",
      "Walkways and steps, unless you add walkway clearing",
      "The ridge the city plow leaves, on Bronze and Silver. Gold and Platinum include it",
      "Commercial lots. Our snow routes are for homes this winter",
    ],
    priceFactors: [
      "Size of the driveway: one car, two cars, three or more, or a long rural lane",
      "Which package you pick",
      "How fast you need us there after a storm",
      "Walkways, salt and ridge removal, if you add them",
    ],
    bestTime: "September or October, or ask about a spot now",
    timing:
      "The best time to reserve is September or October, before the first snow. Mid-winter, a spot is possible wherever a route still has room. Ask and we will tell you straight.",
  },
  "seasonal-snow-contract": {
    problem: "Know what the whole winter costs before it starts",
    fit: [
      "You want to pay one price, not a bill for every storm",
      "You are away for part of the winter and the driveway still has to be clear",
      "You look after a parent's home or a rental in Petawawa or Pembroke",
    ],
    notIncluded: [
      "Salt. It is a separate add-on, not part of any snow package",
      "Walkways and steps, unless you add walkway clearing",
      "The ridge the city plow leaves, on Bronze and Silver. Gold and Platinum include it",
    ],
    priceFactors: [
      "Driveway size",
      "Which package you pick: Bronze, Silver, Gold or Platinum",
      "Add-ons such as walkways, salt and ridge removal",
    ],
    bestTime: "September or October, or ask about a spot now",
    timing:
      "Sign up in September or October, so your driveway can be staked before the ground freezes. Routes are capped, so a mid-season spot depends on where there is still room.",
  },
  "walkway-clearing": {
    problem: "A clear driveway does not help if the steps are ice",
    fit: [
      "Someone at home is older or unsteady on ice",
      "You get deliveries, home care or visitors through the winter",
      "You already have the driveway cleared, but not the path to the door",
    ],
    notIncluded: [
      "The driveway. That is residential snow removal",
      "Salt. It is a separate add-on",
      "Roofs, and decks we have not agreed on in your quote",
    ],
    priceFactors: [
      "Length of the walk and number of steps",
      "How many entrances",
      "Every visit, or a set number of visits",
      "Whether you add salt",
    ],
    bestTime: "With your snow plan, in the fall",
    timing:
      "Add it when you sign up for snow, in September or October. Already on a plan? Ask any time in the winter and we will tell you if your route has room.",
  },
};

export function getServiceDetails(slug: string): ServiceDetails | undefined {
  return Object.prototype.hasOwnProperty.call(serviceDetails, slug) ? serviceDetails[slug] : undefined;
}
