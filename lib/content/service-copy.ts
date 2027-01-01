/**
 * Long-form copy for the service pages. Every service has an entry; what is
 * not included, price and timing live in service-details.ts.
 *
 * Tone: direct, warm, local. No internal division names. No em dashes.
 */

export type ServiceCopy = {
  /** 2-3 benefit-led intro paragraphs rendered under the hero. */
  intro: string[];
  /** "Why homeowners book this" cards. */
  benefits: { title: string; body: string }[];
  /** "How it works" steps, rendered in order. */
  process: { title: string; body: string }[];
  /** Short cross-sell line rendered above the related-services grid. */
  crossSellNote?: string;
};

export const serviceCopy: Record<string, ServiceCopy> = {
  "window-cleaning": {
    intro: [
      "There is a difference between windows that got wiped and windows that got cleaned. You notice it the first sunny morning after we leave: no film, no streaks, no drips dried into the corners. Just glass you forget is there.",
      "Our crews clean inside and out, by hand, with a mop and a squeegee, pane by pane. Frames and sills get wiped down as part of the visit, not as an upsell. Screens can be cleaned at the same time, and second-storey glass is never a problem.",
      "Most Petawawa and Pembroke customers put us on a spring and fall schedule so the house stays bright year-round. One visit is all it takes to see why.",
    ],
    benefits: [
      {
        title: "Streak-free, guaranteed",
        body: "If you spot a streak after we leave, we come back and fix it. That simple.",
      },
      {
        title: "Frames, sills and tracks included",
        body: "Real window cleaning covers the whole window, not just the glass in the middle.",
      },
      {
        title: "Safe at any height",
        body: "Upstairs glass is mopped and squeegeed by hand from a ladder, so two-storey homes get the same finish as bungalows.",
      },
      {
        title: "More light, better views",
        body: "Clean glass genuinely brightens rooms. It is the fastest home refresh there is.",
      },
    ],
    process: [
      {
        title: "Quick quote",
        body: "Tell us your address and roughly how many windows. We quote within one business day, usually from a satellite view without needing a site visit.",
      },
      {
        title: "We show up on time",
        body: "You get a confirmation ahead of the visit. The crew arrives in PVS gear, walks the property with you if you are home, and gets to work.",
      },
      {
        title: "Glass, frames, sills, screens",
        body: "Exterior first, interior if booked, screens rinsed and re-seated. We leave the floors and gardens exactly as we found them.",
      },
      {
        title: "Walk-around finish",
        body: "We check every pane in the light before we call it done. Anything not perfect gets redone on the spot.",
      },
    ],
    crossSellNote:
      "Customers also book: gutter cleaning, house washing, and pressure washing on the same visit.",
  },

  "gutter-cleaning": {
    intro: [
      "Clogged gutters do quiet, expensive damage: water backing under shingles, staining siding, pooling against the foundation, and turning into ice dams by January. Cleaning them twice a year is the cheapest roof insurance you can buy.",
      "We scoop and bag every handful of debris, flush the downspouts until they run clear, and look over the whole system while we are up there. If a hanger is loose or a seam is starting to drip, you hear about it with a photo, not a surprise bill.",
      "Homes under mature trees in Pembroke and along the treed streets of Petawawa fill gutters faster than you would think. A spring and fall visit keeps everything moving.",
    ],
    benefits: [
      {
        title: "Full debris removal",
        body: "Everything comes out by hand and goes into bags, not onto your lawn or flower beds.",
      },
      {
        title: "Downspouts flushed and tested",
        body: "A clean trough with a plugged downspout is still a clogged system. We flush until water runs free.",
      },
      {
        title: "Eyes on your roofline",
        body: "Loose hangers, failing seams, shingle wear: we photograph what we see so small fixes stay small.",
      },
      {
        title: "Ice dam prevention",
        body: "Fall cleaning is the single best defence against winter ice damming in the Valley.",
      },
    ],
    process: [
      {
        title: "Free quote from your address",
        body: "Storey count and roofline length set the price. No site visit needed for most homes.",
      },
      {
        title: "Hand-cleaned, top to bottom",
        body: "We work off ladders with stand-offs that protect your gutters, scooping every run.",
      },
      {
        title: "Flush and inspect",
        body: "Downspouts get flushed, the system gets a once-over, and problem spots get photographed.",
      },
      {
        title: "Clean site, quick report",
        body: "Debris leaves with us. You get a short summary and any photos worth seeing.",
      },
    ],
    crossSellNote:
      "Customers also book: window cleaning and house washing while the crew is already on site.",
  },

  "pressure-washing": {
    intro: [
      "Years of grime come off a driveway in an afternoon. Pressure washing is the most satisfying service we offer: concrete goes from grey-black back to its real colour, walkways stop being slippery, and the whole front of the property suddenly looks cared for.",
      "The skill is in knowing how much pressure each surface can take. Concrete wants power. Interlock wants a lighter pass so the joint sand stays put. Wood decks want low pressure and the right cleaner. Our crews match the method to the material so nothing gets etched, stripped, or gouged.",
      "If you are prepping for a sale, hosting a summer event, or just tired of the green film on the patio, this is the fastest curb-appeal win in the Ottawa Valley.",
    ],
    benefits: [
      {
        title: "Driveways restored",
        body: "Oil spots, tire marks, moss and winter grime lift off. The colour underneath will surprise you.",
      },
      {
        title: "Right pressure, right surface",
        body: "Concrete, interlock, wood and composite each get the correct nozzle, pressure and cleaner.",
      },
      {
        title: "Safer footing",
        body: "Algae film on walkways and steps is a slip hazard. Washing it off protects the people you love.",
      },
      {
        title: "Eco-friendly cleaners",
        body: "Biodegradable solutions, and we rinse plantings before and after every job.",
      },
    ],
    process: [
      {
        title: "Quote by surface",
        body: "Tell us what needs washing: driveway, walkway, patio, deck, steps. We price by area, in writing.",
      },
      {
        title: "Prep and protect",
        body: "Furniture moved, plants rinsed, outlets and fixtures covered before the first pass.",
      },
      {
        title: "Wash and detail",
        body: "Even, overlapping passes with edges and corners done by hand where the machine cannot reach.",
      },
      {
        title: "Final rinse and reset",
        body: "Everything rinsed clean and put back. All that is left is the before-and-after difference.",
      },
    ],
    crossSellNote:
      "Customers also book: house washing and window cleaning to finish the whole exterior in one go.",
  },

  "house-washing": {
    intro: [
      "That green shadow creeping up your north-facing siding is algae, and it does not rinse off with a garden hose. Left alone it spreads, stains, and slowly eats at the finish. Soft washing takes it off completely and keeps it off for seasons, not weeks.",
      "Soft washing is the opposite of blasting. We apply a plant-safe cleaning solution at low pressure, let it do the work, and rinse the siding clean. Vinyl, aluminum, wood and stucco all come back bright without forcing water behind the cladding, which is precisely what high pressure on siding gets wrong.",
      "One visit typically covers siding, soffits, and fascia. Pair it with window cleaning and the whole house looks five years newer by supper time.",
    ],
    benefits: [
      {
        title: "Algae and mildew, gone",
        body: "The cleaning solution kills growth at the root instead of smearing it around, so results last.",
      },
      {
        title: "Gentle on siding",
        body: "Low pressure means no water driven behind cladding, no stripped finish, no loose trim.",
      },
      {
        title: "Plant-safe process",
        body: "Gardens and shrubs get rinsed before and after, and our cleaners are biodegradable.",
      },
      {
        title: "Whole-exterior refresh",
        body: "Siding, soffits and fascia in one visit. It is the biggest visual change per dollar we offer.",
      },
    ],
    process: [
      {
        title: "Walk-around quote",
        body: "Storey count and siding type set the price. Photos by text are enough for most quotes.",
      },
      {
        title: "Pre-rinse and prep",
        body: "Plants watered down, windows and fixtures checked, solution mixed for your siding type.",
      },
      {
        title: "Soft wash application",
        body: "Applied bottom-up for even coverage, dwell time respected, then rinsed top-down.",
      },
      {
        title: "Inspection with you",
        body: "We walk the house together at the end. Any missed spot gets treated before we pack up.",
      },
    ],
    crossSellNote:
      "Customers also book: window cleaning and gutter cleaning on the same visit for a complete exterior reset.",
  },

  "lawn-mowing": {
    intro: [
      "A great lawn is not about one heroic weekend. It is about showing up every week with sharp blades, crisp edges, and a crew that treats your yard like the front lawn of their own place. That is the service: you stop thinking about the lawn, and it starts looking better than it ever did.",
      "Every PVS mowing visit includes the full routine: cut at the right height for the season, string-trim around every obstacle, hard-edge the walks and drive, and blow every surface clean before we roll to the next stop. Weekly or bi-weekly, your choice, on a route schedule you can set your watch to.",
      "We also handle the bigger seasonal jobs that keep turf healthy in the Valley's climate: spring cleanups after the snow lets go, core aeration when the ground is compacted, overseeding to thicken thin spots, and dethatching when the lawn needs to breathe.",
    ],
    benefits: [
      {
        title: "The full routine, every visit",
        body: "Mow, trim, edge, blow. No skipped corners, no clippings on the driveway.",
      },
      {
        title: "Sharp blades, healthy grass",
        body: "Dull blades tear grass and brown the tips. We sharpen constantly so cuts heal clean.",
      },
      {
        title: "A schedule that holds",
        body: "Same crew, same day, all season. Rain delays get made up within 48 hours with a heads-up text.",
      },
      {
        title: "Season-long turf care",
        body: "Spring cleanup, aeration, overseeding and fall recovery available on the same account.",
      },
    ],
    process: [
      {
        title: "Pick your rhythm",
        body: "Weekly or bi-weekly. We recommend weekly through the fast-growth months of May and June.",
      },
      {
        title: "We build the route",
        body: "Your yard joins a route in your neighbourhood, which is how we keep pricing sharp.",
      },
      {
        title: "Cut, trim, edge, clean",
        body: "The full routine every visit, with the cut height adjusted through the season.",
      },
      {
        title: "Season bookends",
        body: "Optional spring cleanup to start the year and a fall cut-down to finish it.",
      },
    ],
    crossSellNote:
      "Customers also book: hedge trimming and landscaping refreshes, since the crew is already on your street.",
  },

  "hedge-trimming": {
    intro: [
      "Nothing says a property is looked after like a sharp hedge line. It is the pinstripe suit of curb appeal: crisp, level, and impossible to fake with a quick once-over. Our crews cut clean faces and square tops that hold their shape for months, then haul away every clipping.",
      "Good trimming is also plant care. Cedars, lilacs, spireas and junipers each want different timing and a different depth of cut, and cutting the wrong amount at the wrong time is how hedges thin out and die back. We time the work to the plant, so your hedge gets thicker and greener every year instead of slowly hollowing out.",
      "Whether it is a knee-high border, a privacy wall of cedars, or shrubs that have not been touched in five years, we bring the trimmers, the ladders, the tarps, and the eye for a straight line. You keep the compliments.",
    ],
    benefits: [
      {
        title: "Lines you can sight down",
        body: "Level tops and flat faces, checked by eye and by line. The difference is obvious from the street.",
      },
      {
        title: "Healthier plants",
        body: "Cuts timed to each species' growth cycle, so hedges thicken instead of thinning out.",
      },
      {
        title: "Total cleanup",
        body: "Tarps down before we start, every clipping raked, bagged, and hauled away when we finish.",
      },
      {
        title: "Overgrowth rescue",
        body: "Years-overgrown shrubs brought back in stages that the plant can actually survive.",
      },
    ],
    process: [
      {
        title: "Photo quote",
        body: "Text us a couple of photos of the hedge or shrubs and we will quote it within one business day.",
      },
      {
        title: "Timed to the plant",
        body: "We book the visit for the window that suits the species, usually late spring or mid-summer for cedars.",
      },
      {
        title: "Trim, shape, square",
        body: "Faces first, then tops, with lines checked as we go. Shrubs get shaped and deadwood pruned out.",
      },
      {
        title: "Rake, bag, gone",
        body: "The lawn under the hedge looks better than before we arrived. Clippings leave with us.",
      },
    ],
    crossSellNote:
      "Customers also book: lawn care, window cleaning, and gutter cleaning. One crew, one visit, one bill.",
  },

  "landscaping-services": {
    intro: [
      "Big curb appeal does not need a big contractor. Most yards are one solid weekend of skilled work away from looking completely different: beds re-edged and mulched, tired plants swapped for ones that thrive here, a heaved paver path re-set flat. That is exactly the size of job we love.",
      "We are already on your street mowing lawns and cleaning windows, which makes us the easy call for the projects that are too big for a Saturday but too small for a design-build firm. Garden bed refreshes, mulch top-ups, crisp bed edging, seasonal planting, sod patches, and full interlock work, from walkway and patio rebuilds down to single-stone repairs, quoted fast and done tidy.",
      "Every project gets a real crew, a real cleanup, and a finished look you can see from the road. No months-long waitlist, no drawings you did not ask for, no surprise extras on the invoice.",
    ],
    benefits: [
      {
        title: "Right-sized projects",
        body: "Bed refreshes, mulching, edging, planting, sod patches, and interlock walkways and patios, built from the base up.",
      },
      {
        title: "Fast, honest quotes",
        body: "Photos or a 15-minute walk-around are enough. Written quote within a business day or two.",
      },
      {
        title: "Tidy crews",
        body: "Tarps for spoil, magnetic sweep for hardware, and a blow-down before we leave. Tidy is the brand.",
      },
      {
        title: "Plants that fit the Valley",
        body: "We plant what actually survives zone 4 winters and Garrison-area sandy soil, not what looked good in a catalogue.",
      },
    ],
    process: [
      {
        title: "Show us the space",
        body: "Photos by text or a quick site visit. Tell us the look you want and the budget you have in mind.",
      },
      {
        title: "Simple written scope",
        body: "One page: what we will do, what it costs, when we can start. No design fees.",
      },
      {
        title: "One clean build day",
        body: "Most refreshes finish in a day or two. Edges cut, fabric and mulch down, plants in, area swept.",
      },
      {
        title: "Easy upkeep after",
        body: "Add the beds to your lawn plan and the crew keeps edges crisp and weeds down all season.",
      },
    ],
    crossSellNote:
      "Customers also book: lawn care, hedge trimming, and window cleaning. We are probably on your street already.",
  },

  "fall-cleanup": {
    intro: [
      "Fall in the Valley is beautiful for about three weeks, and then it is all on your lawn. A proper fall cleanup clears every leaf and branch, cuts the grass down to winter height, and tidies the beds so the property goes into the snow looking sharp and comes out of it healthy.",
      "This is prevention as much as appearance. A leaf mat left over winter smothers turf and breeds snow mould, and overgrown grass mats flat under the first heavy snowfall. One thorough visit in late fall saves your lawn weeks of recovery in April.",
      "A fall cleanup pairs naturally with a gutter cleaning and a seasonal snow contract. One crew, and the whole property is ready for winter.",
    ],
    benefits: [
      {
        title: "Every leaf, gone",
        body: "Raked, tarped, and hauled away, from the lawn, the beds, and the corners the wind stacks them in.",
      },
      {
        title: "Winter-height final cut",
        body: "The last mow of the year at the height that prevents matting and snow mould.",
      },
      {
        title: "Beds put to bed",
        body: "Perennials cut back, annuals cleared, and beds tidied so spring starts clean.",
      },
      {
        title: "One-stop winterizing",
        body: "Add gutter cleaning and snow-contract staking to the same visit and be done with fall in an afternoon.",
      },
    ],
    process: [
      {
        title: "Book your window",
        body: "Reserve in September or early October. We schedule cleanups after the main leaf drop for your street.",
      },
      {
        title: "Clear and cut",
        body: "Leaves and debris off every surface, then the final cut at winter height with crisp edges.",
      },
      {
        title: "Beds and haul-away",
        body: "Cut-backs done, everything loaded and hauled. No curb bags for you to wrestle.",
      },
      {
        title: "Winter-ready walkthrough",
        body: "We leave the property staked (if you have a snow contract) and photo-documented.",
      },
    ],
    crossSellNote:
      "Customers also book: fall gutter cleaning and seasonal snow contracts on the same account.",
  },

  "snow-removal": {
    intro: [
      "Valley winters do not negotiate. When 30 centimetres lands overnight, you either dig for an hour before work or you watch PVS clear the driveway from your kitchen window with a coffee in hand. We know which morning we would pick.",
      "Our seasonal contracts cover your driveway and apron for the whole winter at one seasonal price: unlimited visits during qualifying snowfalls. Salt is a separate add-on for icy days. Every route in Pembroke and Petawawa is cleared by tractor, and tractor-mounted blowers throw snow clear instead of burying your lawn or mailbox.",
      "Contracts are capped per route so the machine is never too far away mid-storm. Routes fill up before the first flake flies, so the earlier you reserve, the better your placement on the run.",
    ],
    benefits: [
      {
        title: "One price for the season",
        body: "No per-storm math, no surprise invoices in February. Your seasonal price covers every qualifying snowfall.",
      },
      {
        title: "You know how fast we come",
        body: "Each package has a finish time, from within 24 hours of the storm on Bronze to within 8 hours on Platinum. Gold and Platinum get priority routing.",
      },
      {
        title: "Tractors on every route",
        body: "Every driveway in Pembroke and Petawawa is cleared by tractor. They handle heavy river snow and tight driveways, and throw snow clear instead of piling it across your lawn.",
      },
      {
        title: "Add what you need",
        body: "Shovelled steps and walkways, and salt for icy days, can each be added to a contract.",
      },
    ],
    process: [
      {
        title: "Lock in your spot",
        body: "Request a quote with your address and driveway type, and we'll price the season for your property.",
      },
      {
        title: "Stakes go in before freeze-up",
        body: "We mark your driveway edges in the fall so the operator knows your property in a whiteout.",
      },
      {
        title: "We watch the sky",
        body: "Qualifying snowfall triggers your route automatically. No calling, no booking, no apps to check.",
      },
      {
        title: "Cleared until spring",
        body: "Storm after storm, the driveway is open. Stakes come out with the thaw.",
      },
    ],
    crossSellNote:
      "Customers also book: walkway clearing as an add-on, and summer lawn care on the same account.",
  },
  "spring-cleanup": {
    intro: [
      "Valley winters leave a lot behind: leaves you missed in November, branches the snow brought down, grit thrown up from the road. Until it is cleared, the grass under it stays wet, flat and brown.",
      "A spring cleanup takes all of it away in one visit. We clear the lawn and beds, cut a clean edge, give the grass its first cut and blow off the walks and drive. Then your regular mowing can start on a yard that is ready for it.",
    ],
    benefits: [
      { title: "A head start for the grass", body: "Light and air get to the lawn weeks sooner than if the debris sits there." },
      { title: "Edges that hold all season", body: "Beds are edged and tidied before the weeds and perennials wake up." },
      { title: "First cut included", body: "The first mow is part of the visit, so the season starts even." },
      { title: "Nothing left at the curb", body: "Hauling is included. The leaves and branches leave with us." },
    ],
    process: [
      { title: "Send photos or your address", body: "Tell us about trees, beds and any storm damage. We quote within one business day." },
      { title: "We wait for firm ground", body: "Working a soaked lawn does more harm than good, so we book once it has thawed and drained." },
      { title: "Clear, edge and cut", body: "Debris off the lawn and out of the beds, edges cut, then the first mow." },
      { title: "Blow down and haul away", body: "Walks and drive are blown clean and everything is loaded up." },
    ],
  },

  aeration: {
    intro: [
      "Grass roots need air and water as much as they need soil. When the ground gets packed down by feet, tires and snow, neither gets through, and the lawn thins out no matter how much you water it.",
      "Core aeration pulls small plugs of soil out of the lawn. That opens up space for water, air and food to reach the roots, and it gives new seed a place to settle.",
    ],
    benefits: [
      { title: "Real cores, not spikes", body: "We pull plugs out of the ground. Spikes only push the soil tighter around the hole." },
      { title: "Even coverage", body: "Full passes across the whole lawn, with attention to the paths that get walked on most." },
      { title: "Water goes in, not off", body: "Rain soaks down to the roots instead of running onto the driveway." },
      { title: "The right time to seed", body: "Seed that falls into the holes touches soil, which is what it needs to sprout." },
    ],
    process: [
      { title: "Tell us about the lawn", body: "Rough size, gates, slopes, and anything buried such as sprinkler lines." },
      { title: "Mark what is hidden", body: "Flag sprinkler heads, dog fences and shallow wires before we arrive." },
      { title: "We pull the cores", body: "The machine works across the lawn in even passes. Damp soil gives the best plugs." },
      { title: "Seed if you want it", body: "Overseeding goes down on the same visit, while the holes are open." },
    ],
  },

  dethatching: {
    intro: [
      "Thatch is the layer of dead stems and roots between the green grass and the soil. A little protects the lawn. Too much acts like a thatched roof: rain and fertilizer sit on top and never reach the roots.",
      "We comb that layer out with a power rake, clean up what comes loose and leave the soil open again. It looks thin at first. A few weeks of growth, and seed if you add it, fills it back in.",
    ],
    benefits: [
      { title: "Water reaches the roots", body: "Once the mat is gone, rain and fertilizer get to the soil." },
      { title: "Cleanup is part of it", body: "Dethatching brings up a surprising amount. We rake it up and take it away." },
      { title: "Ready for seed", body: "Open soil is a good bed for overseeding, on the same visit if you like." },
      { title: "An honest look first", body: "Not every thin lawn has a thatch problem. If aeration would do more for yours, we will say so." },
    ],
    process: [
      { title: "Check the thatch", body: "Cut a small wedge of lawn and send a photo. A brown layer thicker than a finger is worth removing." },
      { title: "Pick the season", body: "Early spring or early fall, when the lawn has time to recover." },
      { title: "Power-rake the lawn", body: "We work across the lawn and lift the dead layer out." },
      { title: "Clean up and seed", body: "Debris is hauled off, and seed goes down if you booked it." },
    ],
  },

  overseeding: {
    intro: [
      "Even a good lawn gets thinner every year. Overseeding puts new grass in among the old, so the lawn thickens up and there is less room for weeds.",
      "The trick is getting seed onto soil, not onto dead grass. We prepare the surface, spread a cold-tolerant blend and leave you a simple watering plan for the weeks that matter.",
    ],
    benefits: [
      { title: "Seed that suits the Valley", body: "A cold-tolerant blend, picked to come back after a long winter." },
      { title: "Prep comes first", body: "We make sure the seed meets soil. That is most of the difference between seed that grows and seed that feeds the birds." },
      { title: "A plan you can follow", body: "You get plain watering instructions for the first few weeks." },
      { title: "Better with aeration", body: "Book both and the seed drops into fresh holes, on one visit." },
    ],
    process: [
      { title: "Show us the thin spots", body: "Photos and a rough size are enough to start a quote." },
      { title: "Prepare the soil", body: "Aeration or a light rake opens the surface so the seed can settle in." },
      { title: "Spread the seed", body: "Evenly across the lawn, heavier where it is bare." },
      { title: "Water and wait", body: "Keep it damp. Sprouts show in 7 to 14 days, with good cover in about 4 to 6 weeks." },
    ],
  },

  "property-maintenance": {
    intro: [
      "Most properties do not need more contractors. They need one that remembers. A maintenance plan puts the mowing, edging, cleanups and seasonal jobs on one schedule, with one crew and one bill.",
      "You choose what goes in. Some people want mowing with a spring and fall cleanup. Others add windows, gutters, a summer wash and a snow plan, and stop thinking about the outside of the house.",
    ],
    benefits: [
      { title: "One point of contact", body: "One number to call, whatever the season or the job." },
      { title: "The seasons change over by themselves", body: "Cleanup turns into mowing, mowing into leaves, and leaves into snow, without a new round of phone calls." },
      { title: "A crew that knows the place", body: "They know where the gate sticks and which bed floods." },
      { title: "Built around your property", body: "You only pay for the services you put in the plan." },
    ],
    process: [
      { title: "Walk us through the year", body: "Tell us what you do now, what gets missed and what you would like to stop doing." },
      { title: "Get a written plan", body: "Which services, how often, and what it costs." },
      { title: "We run the schedule", body: "Visits happen in season, and you hear from us when something needs your decision." },
      { title: "Adjust as you go", body: "Add a wash before a party or a hedge trim in July. The plan can change." },
    ],
  },

  "property-touch-ups": {
    intro: [
      "Every house has a list: the downspout that came loose, the trim that lifted, the weatherstrip that no longer seals. None of it is worth a contractor's visit. All of it gets worse if it is left.",
      "We take care of small exterior fixes, on their own or while we are already there for windows, gutters or washing. Send us the list with photos and we will tell you what we can do.",
    ],
    benefits: [
      { title: "Small is fine", body: "This service exists for the jobs that are too small for a tradesperson." },
      { title: "One visit, several fixes", body: "Add the list to another service and the crew does it while the ladders are up." },
      { title: "You see what we saw", body: "You get a walk-through report, so you know what is fine and what to watch." },
      { title: "Straight answers", body: "If it needs a licensed trade, we say so before you book." },
    ],
    process: [
      { title: "Send the list", body: "A photo of each item and where it is on the house." },
      { title: "We sort it", body: "You hear what we can fix, what needs a trade and what it will cost." },
      { title: "We fix it", body: "On its own visit, or along with your windows, gutters or washing." },
      { title: "Walk-through report", body: "A short summary of what was done and anything we noticed on the way around." },
    ],
  },

  "junk-removal": {
    intro: [
      "Getting rid of one big thing is harder than it should be. It needs a truck, a second person, a trip to the transfer station and most of a Saturday.",
      "Send us a photo instead. We quote it, show up with the trailer, do the lifting and take it away. What can be donated or recycled goes there first, and the rest goes to the transfer station.",
    ],
    benefits: [
      { title: "We do the lifting", body: "Point at it. The crew carries it out and loads it." },
      { title: "Photo quotes", body: "Most loads can be quoted from a couple of pictures." },
      { title: "Donated or recycled first", body: "Usable items go to local charities and recyclables go to the depot." },
      { title: "Quick turnaround", body: "Next day is almost always possible, and often the same day." },
    ],
    process: [
      { title: "Send a photo", body: "Show us the pile and where it is: curb, garage, basement or yard." },
      { title: "Get your price", body: "Based on volume, weight and access." },
      { title: "We load it", body: "The crew carries everything out to the trailer." },
      { title: "It is sorted and gone", body: "Donations, recycling, then the transfer station." },
    ],
  },

  "property-cleanouts": {
    intro: [
      "A cleanout usually comes at a hard time: a parent has moved, a tenant has left, a house has to be ready by a date. There is a lot of it, and all of it needs a decision.",
      "We take the heavy half of that off you. You mark what stays, and we clear the rest, room by room, with donations and recycling separated before anything goes to the transfer station.",
    ],
    benefits: [
      { title: "Whole rooms at a time", body: "Garages, basements and full houses, cleared in one sweep." },
      { title: "Sorted, not just dumped", body: "Donations and recycling are pulled out first." },
      { title: "A receipt if you need one", body: "Ask for an itemized receipt for an estate or a landlord file." },
      { title: "Works to your date", body: "Tell us the closing or move-out date and we plan back from it." },
    ],
    process: [
      { title: "Show us the space", body: "Photos or a walk-through, plus any deadline." },
      { title: "Mark what stays", body: "Move or label anything you are keeping, and look for papers and keepsakes." },
      { title: "We clear it", body: "Room by room, with donations and recycling set apart. Most single-family jobs take a day." },
      { title: "Full property sweep", body: "We go through the space at the end, so nothing is left behind." },
    ],
  },

  "seasonal-snow-contract": {
    intro: [
      "Paying by the storm means the worst winters cost the most. A seasonal contract turns that around: one price, agreed before the snow, for every qualifying storm from November through April.",
      "You choose one of four packages. They differ in how much snow sends us out, how quickly we are done, and whether the city plow's ridge is included. Every route in Petawawa and Pembroke is cleared by tractor.",
    ],
    benefits: [
      { title: "One price, all winter", body: "No bill after each storm, however many there are." },
      { title: "No calls to make", body: "When a storm reaches your package's trigger, you are on the route." },
      { title: "Four levels to choose from", body: "From one pass within 24 hours of a storm to preventative visits done within 8 hours." },
      { title: "Capped routes", body: "We stop adding driveways when a route is full, so the tractor is never too far away." },
    ],
    process: [
      { title: "Compare the packages", body: "Bronze, Silver, Gold and Platinum are side by side on our winter packages page." },
      { title: "Tell us your driveway", body: "Your address and how many cars it holds set the price for the season." },
      { title: "We stake the edges", body: "Markers go in before the ground freezes, so the operator can see your driveway in a whiteout." },
      { title: "Winter takes care of itself", body: "Qualifying storms trigger your route until spring." },
    ],
  },

  "walkway-clearing": {
    intro: [
      "A tractor clears the driveway. It cannot clear the steps. The last few metres to your door are where people slip, and they have to be done by hand.",
      "We shovel the front walk, the steps and the entry on the same visit as your driveway, so the way in is open from the street to the door. Grit goes down on icy days, and salt is there as an add-on.",
    ],
    benefits: [
      { title: "Shovelled by hand", body: "Right up to the door and to the edges of each step." },
      { title: "Done with the driveway", body: "It rides along with your snow visit, so there is no second booking." },
      { title: "Safer for everyone at the door", body: "Kids, parents, home care and the mail all use the same steps." },
      { title: "Grit on icy days", body: "Included with walkway clearing. Salt can be added." },
    ],
    process: [
      { title: "Tell us which paths", body: "Front walk, side door, steps to the deck: list the ones you use." },
      { title: "We add it to your plan", body: "Walkway clearing goes on top of any snow package." },
      { title: "Shovelled on your route", body: "The crew clears the paths on the same visit as the driveway." },
      { title: "Grit where it is icy", body: "On icy days we spread grit, plus salt if you added it." },
    ],
  },
};

export function getServiceCopy(slug: string): ServiceCopy | undefined {
  return serviceCopy[slug];
}
