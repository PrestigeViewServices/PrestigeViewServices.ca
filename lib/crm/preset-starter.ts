import { DRIVEWAY_TIER_DEFS } from "../content/winter-packages";
import type { PresetLine } from "./preset-shared";
import type { DIVISIONS, REPEATS } from "./schedule-shared";

/**
 * The built-in job presets: one for each thing Prestige View Services sells,
 * with what the client gets, the crew checklist and the lines.
 *
 * PRICES. Nothing here is a guessed price. A line carries a price only when
 * this repository already holds one the owner set: today that is the seasonal
 * driveway passes, read from lib/content/winter-packages.ts (never retyped
 * here, so changing a price there changes it here). Every other line is $0:
 * it takes the price of the price-list item with the same name when there is
 * one, and otherwise waits for the owner to type it. The screens flag every
 * line that is still at $0.
 */

export type StarterPreset = {
  key: string;
  name: string;
  division: (typeof DIVISIONS)[number];
  description: string;
  kind: "one_off" | "recurring";
  repeat?: (typeof REPEATS)[number];
  checklist: string[];
  instructions?: string;
  /** `unitPriceCents` is only ever set from a price already held in this repository. */
  lines: { name: string; description?: string; unitPriceCents?: number }[];
};

const GATE = "Close every gate behind you";
const WALK = "Walk the property before you leave";

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * One preset per seasonal driveway pass. The wording and the price both come
 * from the winter packages list. The price is the single-driveway season
 * price, the one the owner set; the bigger sizes there are marked as
 * estimates to confirm, so they are not used and the office changes the
 * price by hand for a bigger driveway.
 */
const SEASONAL_PASSES: StarterPreset[] = DRIVEWAY_TIER_DEFS.map((t) => ({
  key: `snow_seasonal_${t.slug.toLowerCase()}`,
  name: `Seasonal snow removal: ${t.name}`,
  division: "snow",
  kind: "one_off",
  description: `${t.blurb} ${t.features.join(". ")}. One price for the whole season. The price on the line is the single-driveway season price from the winter packages list: change it for a double, triple or long rural driveway.`,
  checklist: ["Stake the driveway before the first snow", "Clear the full width, to the edges marked by the stakes", "Clear in front of the garage door and any second parking spot", "Never pile snow where it blocks sight lines or the neighbour", "Photo when done"],
  instructions: `${t.name} pass. Starts: ${lower(t.compare.triggerDepth)}. Done: ${lower(t.compare.responseTime)}. Each storm: ${lower(t.compare.passesPerStorm)}. City plow ridge: ${t.compare.ridgeRemoval === true ? "included" : "only if the client added it"}. Note obstacles and where to pile the snow on the property file.`,
  lines: [{ name: `Seasonal snow removal: ${t.name}`, description: "Driveway, every qualifying snowfall, full season. Single driveway.", unitPriceCents: t.priceCents.ONE_CAR }],
}));

export const STARTER_PRESETS: StarterPreset[] = [
  // ---- PVS LawnPros ----
  {
    key: "lawn_mow_weekly", name: "Weekly lawn mowing", division: "lawn", kind: "recurring", repeat: "weekly",
    description: "Mow, trim, edge and blow off hard surfaces every week through the season.",
    checklist: ["Pick up toys, hoses and debris before mowing", "Mow at the right height, never more than a third of the blade", "Trim around trees, fences and beds", "Edge the driveway and walkways", "Blow off driveway, walks and patio", GATE],
    lines: [{ name: "Lawn mowing", description: "Mow, trim, edge and blow off hard surfaces" }],
  },
  {
    key: "lawn_mow_biweekly", name: "Bi-weekly lawn mowing", division: "lawn", kind: "recurring", repeat: "biweekly",
    description: "Mow, trim, edge and blow off hard surfaces every second week.",
    checklist: ["Pick up toys, hoses and debris before mowing", "Mow at the right height; double-cut if it is long", "Trim around trees, fences and beds", "Edge the driveway and walkways", "Blow off driveway, walks and patio", GATE],
    lines: [{ name: "Lawn mowing", description: "Mow, trim, edge and blow off hard surfaces" }],
  },
  {
    key: "lawn_mow_once", name: "One-time or overgrown lawn cut", division: "lawn", kind: "one_off",
    description: "A single cut, including long or neglected grass. Clippings bagged or mulched as agreed.",
    checklist: ["Check the lawn for hidden objects first", "Cut in two passes if the grass is long", "Trim and edge", "Bag or rake heavy clippings", "Blow off hard surfaces", GATE],
    lines: [{ name: "Lawn mowing", description: "One-time cut" }, { name: "Overgrown lawn surcharge", description: "Extra time for long grass, when it applies" }],
  },
  {
    key: "lawn_spring_cleanup", name: "Spring cleanup", division: "lawn", kind: "one_off",
    description: "Rake out winter debris, clear beds, first cut and haul everything away.",
    checklist: ["Rake lawn of leaves, sand and winter debris", "Clear beds and around the foundation", "Cut back dead growth", "First mow of the season, if the lawn is ready", "Edge and blow off hard surfaces", "Bag and load all yard waste", WALK],
    lines: [{ name: "Spring cleanup", description: "Raking, bed cleanup and first cut" }, { name: "Yard waste haul-away", description: "Bagging and disposal" }],
  },
  {
    key: "lawn_fall_cleanup", name: "Fall cleanup", division: "lawn", kind: "one_off",
    description: "Leaf removal, final cut, beds cleared and everything hauled away before the snow.",
    checklist: ["Blow and rake leaves from lawn and beds", "Clear leaves from window wells and along fences", "Final mow, cut slightly shorter for winter", "Bag and load all leaves", "Blow off driveway and walks", WALK],
    lines: [{ name: "Fall cleanup", description: "Leaf removal and final cut" }, { name: "Yard waste haul-away", description: "Bagging and disposal" }],
  },
  {
    key: "lawn_aeration", name: "Core aeration", division: "lawn", kind: "one_off",
    description: "Core aeration to relieve compaction so water, air and nutrients reach the roots.",
    checklist: ["Confirm sprinkler heads, invisible fences and shallow lines are flagged", "Lawn mowed and watered beforehand where possible", "Two passes on high-traffic areas", "Leave the cores on the lawn to break down", "Tell the client to water for the next two weeks"],
    instructions: "Ask the client about sprinkler heads, dog fences and cable lines before starting.",
    lines: [{ name: "Core aeration", description: "Full lawn, cores left to break down" }],
  },
  {
    key: "lawn_dethatching", name: "Dethatching", division: "lawn", kind: "one_off",
    description: "Power-rake the lawn to lift dead thatch, then rake up and haul it away.",
    checklist: ["Mow first if the grass is long", "Power-rake in two directions", "Rake up and bag all thatch", "Blow off hard surfaces", "Recommend overseeding if the lawn is thin"],
    lines: [{ name: "Dethatching", description: "Power raking of the full lawn" }, { name: "Yard waste haul-away", description: "Thatch bagged and removed" }],
  },
  {
    key: "lawn_overseeding", name: "Overseeding", division: "lawn", kind: "one_off",
    description: "Spread quality grass seed over the existing lawn to thicken it and fill thin spots.",
    checklist: ["Mow short and clear debris first", "Spread seed evenly at the right rate", "Extra seed on bare or thin patches", "Leave the watering sheet with the client"],
    instructions: "Best done right after aeration. The client must keep the seed damp for two to three weeks.",
    lines: [{ name: "Overseeding", description: "Seed for the full lawn" }, { name: "Topdressing", description: "Soil or compost over the seed, when ordered" }],
  },
  {
    key: "lawn_aerate_overseed", name: "Aeration and overseeding package", division: "lawn", kind: "one_off",
    description: "Core aeration followed by overseeding the same day: the best way to thicken a tired lawn.",
    checklist: ["Flag sprinkler heads and shallow lines", "Aerate, two passes on high-traffic areas", "Overseed straight after, extra on thin patches", "Leave the watering sheet with the client"],
    lines: [{ name: "Core aeration", description: "Full lawn" }, { name: "Overseeding", description: "Seed for the full lawn" }],
  },
  {
    key: "lawn_fertilizer", name: "Fertilizer application", division: "lawn", kind: "one_off",
    description: "Granular fertilizer matched to the season, applied evenly across the lawn.",
    checklist: ["Check the weather: no heavy rain in the next 24 hours", "Calibrate the spreader", "Apply evenly, two directions", "Blow granules off driveway, walks and patio", "Leave the after-care note"],
    lines: [{ name: "Fertilizer application", description: "Granular, seasonal blend" }],
  },
  {
    key: "lawn_hedges", name: "Hedge and shrub trimming", division: "lawn", kind: "one_off",
    description: "Shape hedges and shrubs, then clean up and haul away the clippings.",
    checklist: ["Agree the height and shape with the client first", "Trim tops level and sides tapered", "Rake out clippings from inside the hedge and the beds", "Bag and load all clippings", "Blow off hard surfaces"],
    lines: [{ name: "Hedge and shrub trimming", description: "Shaping and cleanup" }, { name: "Yard waste haul-away", description: "Clippings bagged and removed" }],
  },
  {
    key: "lawn_beds", name: "Garden bed cleanup and mulch", division: "lawn", kind: "one_off",
    description: "Weed and edge the beds, then top them up with fresh mulch.",
    checklist: ["Weed every bed by the root", "Cut a clean edge along the lawn", "Spread mulch evenly, about three inches", "Keep mulch off stems and the foundation", "Sweep or blow off hard surfaces"],
    lines: [{ name: "Garden bed weeding and edging", description: "All beds" }, { name: "Mulch installed", description: "Per cubic yard, supplied and spread" }],
  },
  {
    key: "lawn_property_care", name: "Property maintenance visit", division: "lawn", kind: "recurring", repeat: "monthly",
    description: "A regular visit for the odd jobs: weeding, trimming, tidying and whatever the property needs that day.",
    checklist: ["Read the client's list for this visit", "Do the listed work in the order of priority", "Note anything that needs a quote and tell the office", "Haul away waste", WALK],
    lines: [{ name: "Property maintenance", description: "Labour, per hour" }, { name: "Materials", description: "As used" }],
  },

  // ---- PVS ClearView ----
  {
    key: "clear_windows_exterior", name: "Window cleaning: exterior", division: "exterior", kind: "one_off",
    description: "Every exterior window cleaned streak-free, frames and sills wiped.",
    checklist: ["Count the windows and note any that are cracked or sealed shut", "Protect plants and furniture under the windows", "Wash, squeegee and detail every pane", "Wipe frames and sills", "Final check from the ground for streaks"],
    lines: [{ name: "Exterior window cleaning", description: "All exterior glass, frames and sills" }],
  },
  {
    key: "clear_windows_in_out", name: "Window cleaning: inside and out", division: "exterior", kind: "one_off",
    description: "All glass cleaned inside and out, screens washed, tracks and sills wiped.",
    checklist: ["Shoe covers on before going inside", "Move and put back anything on the sills", "Remove, wash and refit screens", "Clean inside glass, then outside glass", "Wipe tracks, frames and sills", "Walk through with the client before leaving"],
    instructions: "Someone must be home for the inside. Shoe covers every time.",
    lines: [{ name: "Exterior window cleaning", description: "All exterior glass" }, { name: "Interior window cleaning", description: "All interior glass" }, { name: "Screen cleaning", description: "Removed, washed and refitted" }, { name: "Tracks and sills", description: "Vacuumed and wiped" }],
  },
  {
    key: "clear_gutters", name: "Gutter cleaning", division: "exterior", kind: "one_off",
    description: "Gutters cleared by hand, downspouts flushed and tested, debris bagged and removed.",
    checklist: ["Set the ladder safely: stabiliser on, three points of contact", "Clear every run by hand", "Flush each downspout and confirm it runs clear", "Note loose hangers, leaks or damage with a photo", "Bag all debris and clean up the ground", "Before and after photos"],
    instructions: "Never work from the roof edge without fall protection. Report damage to the office with photos.",
    lines: [{ name: "Gutter cleaning", description: "All gutters cleared by hand" }, { name: "Downspout flush", description: "Each downspout flushed and tested" }],
  },
  {
    key: "clear_pressure_driveway", name: "Pressure washing: driveway and walkways", division: "exterior", kind: "one_off",
    description: "Driveway, walkways and steps pressure washed to lift dirt, moss and stains.",
    checklist: ["Move vehicles, mats and planters", "Pre-treat oil and rust stains", "Surface-clean evenly, no wand stripes", "Rinse toward the street, away from the house", "Rinse nearby siding, doors and plants", "Before and after photos"],
    lines: [{ name: "Pressure washing: driveway", description: "Full driveway" }, { name: "Pressure washing: walkways and steps", description: "All walkways and entry steps" }],
  },
  {
    key: "clear_pressure_deck", name: "Pressure washing: deck or patio", division: "exterior", kind: "one_off",
    description: "Deck or patio washed at the right pressure for the surface, furniture moved and put back.",
    checklist: ["Move furniture, planters and the barbecue", "Low pressure on wood, with the grain", "Clean railings, stairs and skirting", "Rinse the house wall and windows nearby", "Put everything back", "Before and after photos"],
    instructions: "Wood marks easily: test a hidden spot first and keep the tip moving.",
    lines: [{ name: "Pressure washing: deck or patio", description: "Surface, stairs and railings" }],
  },
  {
    key: "clear_house_wash", name: "House washing (soft wash)", division: "exterior", kind: "one_off",
    description: "Low-pressure soft wash of siding, soffits and trim to remove dirt, algae and cobwebs.",
    checklist: ["Close windows, cover outlets and door locks", "Wet down plants before and after", "Apply the wash from the bottom up, rinse from the top down", "Rinse windows and doors clean", "Check every side for missed patches", "Before and after photos"],
    instructions: "Soft wash only on siding. Never high pressure on vinyl, stucco or painted wood.",
    lines: [{ name: "House washing", description: "Soft wash of siding, soffits and trim" }],
  },
  {
    key: "clear_exterior_package", name: "Exterior refresh package", division: "exterior", kind: "one_off",
    description: "House wash, exterior windows and gutters in one visit: the full curb-appeal reset.",
    checklist: ["Gutters first, then the house wash, windows last", "Flush and test every downspout", "Protect plants and cover outlets", "Detail every pane after the wash has dried", "Before and after photos of every side"],
    lines: [{ name: "House washing", description: "Soft wash of siding, soffits and trim" }, { name: "Exterior window cleaning", description: "All exterior glass" }, { name: "Gutter cleaning", description: "All gutters and downspouts" }],
  },

  // ---- PVS SnowLand ----
  ...SEASONAL_PASSES,
  {
    key: "snow_walkways", name: "Walkway snow service", division: "snow", kind: "one_off",
    description: "Front walk, porch, steps and the path to the door shovelled. Sold with a driveway pass or on its own, as a pack of visits or for the season: set the price for what the client chose.",
    checklist: ["Shovel the walk, the steps and the landing", "Clear to the door and the mailbox", "Spread ice melt on steps when it is icy", "Keep snow off garden beds and shrubs"],
    lines: [{ name: "Walkway snow service", description: "Walkway, porch and steps shovelled" }],
  },
  {
    key: "snow_per_visit", name: "Residential snow removal: per visit", division: "snow", kind: "one_off",
    description: "One driveway clearing, billed for that visit, for clients without a seasonal pass.",
    checklist: ["Confirm the edges of the driveway before starting", "Clear the full width and the apron at the street", "Clear in front of the garage door", "Photo when done"],
    lines: [{ name: "Snow removal: per visit", description: "Driveway, one visit" }],
  },
  {
    key: "snow_salting", name: "Salting and de-icing", division: "snow", kind: "one_off",
    description: "Salt or ice melt spread on the driveway, walkway and steps after clearing, or on its own when it is icy.",
    checklist: ["Spread evenly: more on slopes, steps and shaded spots", "Keep salt off lawns and garden beds", "Note the amount used"],
    lines: [{ name: "Salting and de-icing", description: "Driveway, walkway and steps" }],
  },
  {
    key: "snow_staking", name: "Driveway staking (pre-season)", division: "snow", kind: "one_off",
    description: "Marker stakes set along the driveway edges and around obstacles before the ground freezes.",
    checklist: ["Stake both edges every few metres", "Mark curbs, planters, hydrants and lawn edges", "Photo of the staked driveway for the property file", "Note obstacles and where the client wants the snow piled"],
    lines: [{ name: "Driveway staking", description: "Stakes supplied and set" }],
  },

  // ---- Other work PVS takes on ----
  {
    key: "lights_install", name: "Holiday lights: install", division: "lights", kind: "one_off",
    description: "Lights designed, supplied and installed on the roofline, trees or shrubs, on a timer.",
    checklist: ["Confirm the design and the power source with the client", "Test every strand before it goes up", "Clips only: no staples or nails", "Set and test the timer", "Photo of the finished display, lit"],
    lines: [{ name: "Holiday lights installation", description: "Design, supply and install" }],
  },
  {
    key: "lights_takedown", name: "Holiday lights: takedown", division: "lights", kind: "one_off",
    description: "Lights taken down, checked, labelled and stored for next season.",
    checklist: ["Take down every strand and clip", "Check for damage and note what needs replacing", "Coil, label and box by section", "Leave the property clean"],
    lines: [{ name: "Holiday lights takedown", description: "Removal, labelling and storage" }],
  },
  {
    key: "interlock_clean_sand", name: "Interlock cleaning and re-sanding", division: "interlock", kind: "one_off",
    description: "Interlock pressure washed, weeds removed and joints refilled with polymeric sand.",
    checklist: ["Remove weeds and moss from the joints", "Pressure wash evenly", "Let the surface dry fully before sanding", "Sweep polymeric sand into every joint and compact", "Blow off the surface, then mist to set the sand", "Before and after photos"],
    instructions: "Polymeric sand needs a dry surface and no rain for 24 hours. Check the forecast.",
    lines: [{ name: "Interlock cleaning", description: "Pressure wash and weed removal" }, { name: "Polymeric sand installed", description: "Joints refilled and set" }],
  },
  {
    key: "other_custom", name: "Custom job", division: "other", kind: "one_off",
    description: "A blank job for work that does not fit a preset. Add the lines that apply.",
    checklist: ["Read the office notes before starting", "Before and after photos", WALK],
    lines: [{ name: "Labour", description: "Per hour" }, { name: "Materials", description: "As used" }],
  },
];

/** A starter preset as the lines the database stores: one of each, taxable, and $0 unless this repository already holds the price. */
export const starterLines = (p: StarterPreset): PresetLine[] =>
  p.lines.map((l) => ({ name: l.name, description: l.description ?? "", qtyHundredths: 100, unitPriceCents: l.unitPriceCents ?? 0, unitCostCents: 0, taxable: true }));
