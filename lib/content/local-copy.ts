/**
 * Unique copy for the town × service combination pages, keyed
 * "<serviceSlug>/<areaSlug>". Every entry is written from scratch for that
 * exact pairing: the anti-doorway-page layer. Combos without an entry fall
 * back to the compact template.
 *
 * Rules: no internal division names, no em dashes, no paragraph reuse
 * between entries. Petawawa entries lead with the military angle.
 */

export type LocalCopy = {
  /** 2 unique intro paragraphs for this service-in-town page. */
  intro: string[];
  /** 1-2 town-specific FAQs, also emitted as FAQPage JSON-LD. */
  faqs?: { q: string; a: string }[];
};

export const localCopy: Record<string, LocalCopy> = {
  // ---------------- WINDOW CLEANING ----------------
  "window-cleaning/petawawa": {
    intro: [
      "Petawawa is our home town, and window cleaning here comes with the discount we are proudest of: serving members, veterans, and military families save on every visit. From PMQs near the base to the big riverfront panes out at Black Bay, the crew that shows up is the same one your neighbours already know.",
      "Base-area homes deal with a specific kind of grime: dust off the training areas and hard water spotting from sprinklers. We clean glass, frames, sills, and screens by hand, so the film actually comes off instead of moving around.",
    ],
    faqs: [
      {
        q: "Do military families get a discount on window cleaning in Petawawa?",
        a: "Yes. Serving members, veterans, military families, and first responders save 10% on window cleaning and every other PVS service. Mention your connection to the Garrison when you book.",
      },
      {
        q: "Can you clean my windows while I'm away on tasking?",
        a: "Absolutely. Exterior cleans don't need anyone home, we send photos when the job is done, and billing is handled by e-transfer or card on file.",
      },
    ],
  },
  "window-cleaning/pembroke": {
    intro: [
      "Pembroke's older homes have the best windows in the Valley and the hardest ones to keep clean: tall double-hungs, storm panes, and wood frames that deserve better than a rushed squeegee. Our crews hand-detail heritage glass downtown and around the older streets, and give the two-storey vinyl builds out west the same mop and squeegee finish.",
      "Spring pollen off the mature maples and fall grime are the two big window events in Pembroke. Most customers here book exactly those two visits and stay bright all year.",
    ],
    faqs: [
      {
        q: "Can you handle storm windows and older frames in Pembroke?",
        a: "Yes. We remove and clean storm panes where they are designed to come out, hand-wash the primary glass, and dry the frames so old paint and glazing stay intact.",
      },
    ],
  },
  "window-cleaning/deep-river": {
    intro: [
      "Windows in Deep River fight the river. Moist air off the Ottawa carries fine residue that dries onto glass, and homes along Riverside Drive and near the waterfront show it within weeks of a DIY clean. A proper mop and squeegee clean gets the film off and keep it off longer.",
      "We route Deep River weekly through the season, so spring and fall window packages line up with gutter visits. One crew, one stop, the whole exterior handled while you are at work.",
    ],
    faqs: [
      {
        q: "Why do river-facing windows in Deep River get dirty so fast?",
        a: "Humidity off the river carries minerals and organics that settle on glass and dry into a haze. It is worst on water-facing panes. Professional cleaning removes it fully, which slows how fast it rebuilds.",
      },
    ],
  },
  "window-cleaning/chalk-river": {
    intro: [
      "Chalk River window cleaning rides our Deep River routes, which means rural addresses off the Highway 17 corridor get scheduled service instead of a some-week-maybe visit. Year-round homes and cottages toward Manitou Lake both make the run.",
      "Treed lots are beautiful and terrible for glass: pollen in June, sap flecks in high summer, and spider webbing in every corner by fall. We clean glass, frames, sills, and screens so the whole window looks new, not just the middle of it.",
    ],
    faqs: [
      {
        q: "Do you clean cottage windows near Chalk River seasonally?",
        a: "Yes. Plenty of Manitou Lake area cottages book an opening clean in spring and a closing clean in fall, timed with our regular Chalk River runs.",
      },
    ],
  },

  // ---------------- GUTTER CLEANING ----------------
  "gutter-cleaning/petawawa": {
    intro: [
      "Gutter cleaning in Petawawa comes with our military and veteran discount, and with a crew that knows the town's rooflines street by street. The tall pines around Black Bay and Petawawa Point drop needles all season long, which pack into gutters tighter than leaves ever do.",
      "For families juggling postings and deployments, we make this the easiest chore to hand off: no one needs to be home, debris leaves with us, and you get photos of the clean troughs and any spots worth watching.",
    ],
    faqs: [
      {
        q: "How often do Petawawa homes near the pines need gutter cleaning?",
        a: "Homes under pine cover around Black Bay and the Point usually need spring and fall visits, and heavy-cover properties benefit from a third. Needles compact and hold water worse than leaves, so they can't wait for spring.",
      },
      {
        q: "Does the military discount apply to gutter cleaning?",
        a: "Yes. The discount applies to every PVS service, gutter cleaning included. Mention your service when you request the quote.",
      },
    ],
  },
  "gutter-cleaning/pembroke": {
    intro: [
      "If your Pembroke street has those gorgeous mature maples, your gutters are working hard. Older brick homes downtown carry deep eaves and original troughs that fill fast and overflow onto fascia and foundation plantings when they do.",
      "We hand-clean every run, flush the downspouts, and photograph anything that needs attention, which on older Pembroke homes is often a seam or a hanger that a ten-dollar fix keeps from becoming a fascia repair.",
    ],
    faqs: [
      {
        q: "My Pembroke home overflows at one corner every rain. Can you fix that?",
        a: "Usually the culprit is a packed downspout elbow or a low spot in the run. We flush the system, find the blockage, and re-fasten or re-slope where the fix is minor. Bigger repairs get flagged with photos first.",
      },
    ],
  },
  "gutter-cleaning/deep-river": {
    intro: [
      "Deep River's tall pines are relentless: needles year-round and cones in the fall. Add the freeze-thaw swings coming off the river and clogged troughs turn into ice dams.",
      "Our crews scoop by hand, flush every downspout, and check hangers while they are up there. For heavily treed properties around Holm Park we recommend spring, mid-fall, and late-fall visits, and we will tell you honestly if your home only needs two.",
    ],
    faqs: [
      {
        q: "When should Deep River gutters be cleaned before winter?",
        a: "Late fall, after the needles and leaves have mostly finished dropping and before the first hard freeze. A clear system going into winter is the best ice-dam prevention there is.",
      },
    ],
  },
  "gutter-cleaning/chalk-river": {
    intro: [
      "Bush lots around Chalk River mean gutters catch everything: leaves, needles, keys, and the odd tennis ball. Because our visits ride the Deep River route, rural homes here get scheduled spring and fall cleans instead of waiting for a crew to be in the area.",
      "Metal roofs are common on Chalk River homes and cottages, and they shed into gutters at speed. We re-seat what the snow slides knock loose and make sure the troughs are ready to drink the spring melt.",
    ],
    faqs: [
      {
        q: "Do you service seasonal cottages near Chalk River?",
        a: "Yes. Cottage owners book a spring clean at opening and a late-fall clean at closing, and we coordinate access so you don't need to make a special trip out.",
      },
    ],
  },
  // ---------------- PRESSURE WASHING ----------------
  "pressure-washing/petawawa": {
    intro: [
      "Petawawa driveways earn their grime: sand and grit from base traffic, winter salt, and hot summers that bake it all in. A pressure wash brings concrete and interlock back to their real colour in an afternoon, and the military and veteran discount applies here like everywhere else at PVS.",
      "We wash a lot of PMQ and rental move-outs in this town. If you are posting out and the driveway, walkway, and patio need to look like inspection day, one visit handles it.",
    ],
    faqs: [
      {
        q: "Can you pressure wash before a posting-season move-out in Petawawa?",
        a: "Yes. Book a week or two ahead of your out-clearance date and the driveway, walks, and patio will show like new.",
      },
    ],
  },
  "pressure-washing/pembroke": {
    intro: [
      "Pembroke's older neighbourhoods hide beautiful hardscape under years of buildup: brick walkways, concrete steps, and stone porches that come back to life under the right pressure and the right technique. The west end's bigger modern driveways are a straight power job. We do both, correctly.",
      "Moss loves the shaded north sides of Pembroke's mature streets. It is slippery on stairs and destructive in mortar joints, and washing it off each spring is cheaper than repointing later.",
    ],
    faqs: [
      {
        q: "Will pressure washing damage the mortar on my older Pembroke walkway?",
        a: "Not the way we do it. Aged mortar and brick get lower pressure, wider fan tips, and more dwell time with the cleaner, which lifts the grime without chewing the joints.",
      },
    ],
  },
  "pressure-washing/deep-river": {
    intro: [
      "Shade and river humidity make Deep River a moss and algae town. Driveways under the pines grow a green film that turns slick every rain, and decks facing the water darken a shade a year. Pressure washing resets all of it.",
      "We match pressure to surface: full power for concrete, gentler passes for interlock and wood, and the right biodegradable cleaner for each. Riverside Drive properties get their view path back without a single gouged deck board.",
    ],
    faqs: [
      {
        q: "How often do shaded Deep River driveways need washing?",
        a: "Deeply shaded drives under pine cover may want an annual rinse of the green film before it thickens.",
      },
    ],
  },
  "pressure-washing/chalk-river": {
    intro: [
      "Long rural driveways, big parking pads, and the kind of equipment-yard concrete that works for a living: Chalk River pressure washing is honest work and satisfying to watch. We ride the Deep River route, so the machine is nearby more often than you would guess.",
      "Cottage decks and docks toward Manitou Lake get careful low-pressure treatment. The grey washes off; the wood stays whole.",
    ],
    faqs: [
      {
        q: "Can you wash my deck without stripping the stain?",
        a: "If the stain is sound, yes: low pressure and the right cleaner brighten the wood without cutting through the finish. If the stain is already failing, we will show you before we wash so there are no surprises.",
      },
    ],
  },

  // ---------------- HOUSE WASHING ----------------
  "house-washing/petawawa": {
    intro: [
      "A soft wash is the fastest way to make a Petawawa home look years newer. Algae shows up hard on the shaded sides of the newer builds around town, and the base area's sandy dust films onto siding by mid-summer.",
      "Low pressure and a plant-safe cleaning solution take siding, soffits, and fascia back to bright without driving water behind the cladding.",
    ],
    faqs: [
      {
        q: "Is house washing safe for the vinyl siding on newer Petawawa builds?",
        a: "Yes, soft washing was designed for exactly that. Low pressure plus the right cleaner kills the algae and rinses clean, with no water forced behind the vinyl and no stripped finish.",
      },
    ],
  },
  "house-washing/pembroke": {
    intro: [
      "Pembroke homes wear their north side badly: green algae film creeping up the shaded face while the street side stays presentable. Our soft wash treats the whole exterior, brick and vinyl alike, so the house matches itself again.",
      "For the heritage homes downtown, we adjust cleaners for painted wood trim and old brick, and rinse gently around original glazing. The grime leaves; the character stays.",
    ],
    faqs: [
      {
        q: "Can you soft wash older painted wood homes in Pembroke?",
        a: "Yes, with a milder mix and more rinse care than vinyl gets. Sound paint comes through clean. If paint is already flaking, washing will loosen it further, and we will walk the house with you first and say so.",
      },
    ],
  },
  "house-washing/deep-river": {
    intro: [
      "River humidity feeds algae, and Deep River homes know it: the green creep starts low on the shaded side and climbs a little every season. Soft washing kills the growth at the root rather than smearing it, which is why our washes here stay clean for seasons instead of weeks.",
      "Pines add their own layer of sap flecks and pollen. Siding, soffits, and fascia all get treated and rinsed, and the difference on a white or light-coloured house is startling.",
    ],
    faqs: [
    ],
  },
  "house-washing/chalk-river": {
    intro: [
      "Homes tucked into the bush around Chalk River live in the shade, and shade means algae, moss on the north roofline, and siding that dulls green before it dulls grey. Our soft wash routes through with the Deep River runs and resets the whole exterior.",
      "Cottages get the same treatment on a schedule that suits the seasons: a spring wash so the place opens bright, and everything sound and clean before closing in the fall.",
    ],
    faqs: [
      {
        q: "Is the cleaning solution safe for the trees and bush close to my house?",
        a: "Yes. We pre-rinse surrounding plantings, use biodegradable cleaners, and rinse everything down again after. Tight tree lines around Chalk River homes are normal working conditions for us.",
      },
    ],
  },
  // ---------------- LAWN MOWING ----------------
  "lawn-mowing/petawawa": {
    intro: [
      "Petawawa lawns grow on sand, and sandy soil is unforgiving: cut too short in July and the lawn browns in a week. Our crews run higher summer cut heights and sharp blades, which is most of the secret to the good-looking lawns on our routes. The military and veteran discount applies.",
      "For families mid-deployment or between postings, weekly mowing is the chore that most needs to disappear. It shows up on route day, the edges get trimmed, the walks get blown clean, and the photo lands in your inbox.",
    ],
    faqs: [
      {
        q: "Why does my Petawawa lawn brown out every July?",
        a: "Sandy soil drains fast and short-cut grass has no shade for its own roots. We raise cut heights through the heat, keep blades sharp so tips heal instead of fraying, and your lawn holds colour longer. Watering deeply and less often helps too.",
      },
      {
        q: "Can you keep mowing while we're away on leave or tasking?",
        a: "That is precisely what recurring service is for. The crew comes on schedule whether anyone is home or not, and photo updates show the yard is handled.",
      },
    ],
  },
  "lawn-mowing/pembroke": {
    intro: [
      "Pembroke's older streets shade their lawns under big maples, and shaded turf wants a different cut than the sun-blasted new subdivisions out west: higher, less often, with sharp blades that don't tear the thinner grass. Our crews run both kinds of lawn on the same route and adjust as they go.",
      "Every visit is the full routine: cut, string-trim around the trees and beds these older properties always have, hard-edge the walks, and blow everything clean, including the sidewalk out front, because in Pembroke people notice.",
    ],
    faqs: [
      {
        q: "Can grass actually grow well under Pembroke's big maples?",
        a: "It can hold its own with the right care: taller cuts, overseeding with shade-tolerant blends in fall, and accepting that deep-shade patches may want mulch or groundcover instead. We will tell you which fight is winnable.",
      },
    ],
  },

  // ---------------- HEDGE TRIMMING ----------------
  "hedge-trimming/petawawa": {
    intro: [
      "Petawawa properties love their cedar privacy hedges, and nothing sharpens a property line like a freshly squared one. Our crews cut level tops and clean faces on everything from PMQ-height borders to the tall walls around Black Bay yards, with the military and veteran discount applied to the invoice.",
      "Timing matters more than people think: cedars here want late spring or mid-summer cuts so the growth heals before winter. We book the visit for the plant's calendar, not just ours.",
    ],
    faqs: [
      {
        q: "When should cedar hedges in Petawawa be trimmed?",
        a: "Late spring after the first growth flush, with an optional mid-summer touch-up for razor lines. Avoid hard cuts in late fall, since fresh cuts heading into a Valley winter invite browning.",
      },
    ],
  },
  "hedge-trimming/pembroke": {
    intro: [
      "Pembroke's established gardens carry decades-old lilacs, spireas, and foundation shrubs that deserve pruning, not shearing. We shape them for flower and form, and we square the cedar hedges that line the older streets until you can sight down them like a rifle barrel.",
      "Overgrown is our specialty here. A shrub line that has eaten the front walk comes back over a staged season or two, cut in stages the plants can survive.",
    ],
    faqs: [
      {
        q: "My Pembroke lilacs are huge and barely bloom. Can you fix them?",
        a: "Usually, yes. Old lilacs respond to renewal pruning: removing a third of the oldest stems at the base each year for three years. Blooms return as younger wood takes over. It is a rescue we do a lot in Pembroke.",
      },
    ],
  },
  "hedge-trimming/deep-river": {
    intro: [
      "Deep River gardens grow well in the river air, and the cedars grow best of all, straight past window height if a season goes missed. Our crews bring the pole trimmers and platform ladders that tall hedges demand, then rake and haul every clipping.",
      "We also prune the ornamentals this town is quietly full of: dogwoods, spireas, and foundation junipers shaped so the house looks tended, not trimmed into gumdrops.",
    ],
    faqs: [
      {
        q: "My Deep River hedge is over ten feet. Is that a problem?",
        a: "No, tall hedges are routine for us. Pole equipment and ladders handle the height, and we can also plan a gradual height reduction over two seasons if you want it brought down.",
      },
    ],
  },
  "hedge-trimming/chalk-river": {
    intro: [
      "Chalk River properties blur into the bush, and the hedge line is what draws the boundary back. We square the cedars, reclaim the shrubs the wild has been recruiting, and haul the trimmings so the edge between yard and forest is crisp again.",
      "Riding the Deep River route means rural addresses get scheduled hedge visits, timed for the season the plants want rather than whenever a crew happens by.",
    ],
    faqs: [
      {
        q: "Half my hedge has gone wild. Can it be saved?",
        a: "Usually. Cedar recovers well if the green growth is still there, and staged cuts over a season or two bring shape back. Where sections are truly dead we say so and suggest patch planting.",
      },
    ],
  },
  // ---------------- LANDSCAPING PROJECTS ----------------
  "landscaping-services/petawawa": {
    intro: [
      "Petawawa moves on posting season, and so does its landscaping: bed refreshes before a house lists, curb appeal packages for new owners, and low-maintenance plantings for families who would rather spend summer at the beach than weeding. The military and veteran discount applies to project work too.",
      "We plant for this town's sandy soil and open sun: tough perennials, mulch that actually holds moisture, and edging that keeps its line. Interlock walkways, paver repairs, and sod patches round out most jobs.",
    ],
    faqs: [
      {
        q: "Can you refresh my landscaping before I sell my Petawawa home?",
        a: "Yes, pre-listing refreshes are some of our most common Petawawa projects. Fresh mulch, crisp edges, a few strategic plants, and repaired walkway pavers change the listing photos completely.",
      },
    ],
  },
  "landscaping-services/pembroke": {
    intro: [
      "Pembroke's established gardens are the good kind of problem: mature beds that need editing, not replacing. We refresh what decades built, cut clean edges, top up mulch, divide what is crowded, and patch the paver walkways that heave a little more each winter.",
      "For the west-end new builds the job is the opposite: builder-basic yards that need foundation beds, a tree in the right place, and enough structure that the house stops looking parked on a lawn.",
    ],
    faqs: [
      {
        q: "Can you fix the heaved brick walkway at my older Pembroke home?",
        a: "Usually. We lift the affected section, re-level the base with fresh screenings, and re-set the original brick, keeping the character while losing the trip hazard.",
      },
    ],
  },
  "landscaping-services/deep-river": {
    intro: [
      "Deep River gardens grow in filtered pine light, and the best ones leaning into it: shade beds of hosta and fern, mulched islands around the big trunks, and moss-tolerant paths down toward the water. We refresh, edge, and plant with the town's canopy in mind.",
      "Waterfront properties get extra care with what washes downhill: we keep new beds and mulch stable on slopes and out of the river's way.",
    ],
    faqs: [
      {
        q: "What grows well in the pine shade of Deep River yards?",
        a: "Shade perennials thrive here: hostas, ferns, astilbe, and groundcovers that take acidic needle fall in stride. We design the bed for the light you actually have.",
      },
    ],
  },
  "landscaping-services/chalk-river": {
    intro: [
      "Chalk River projects are about drawing the line between kept and wild: defined beds at the house, a mulched edge where the lawn meets the bush, and pathways that make the property feel planned. Modest work, big visual payoff.",
      "Because we ride the Deep River route, project days are easy to schedule.",
    ],
    faqs: [
      {
        q: "Can a small landscaping project really change a bush-lot property?",
        a: "More than anywhere else, honestly. On a wild backdrop, one day of clean edges, mulch, and a few structured plantings reads as a complete transformation.",
      },
    ],
  },

  // ---------------- SNOW REMOVAL ----------------
  "snow-removal/petawawa": {
    intro: [
      "Petawawa mornings do not wait for shovelling, and neither do parade timings. Our snow routes are built around this town, cleared through the storm so driveways are open when the base traffic starts moving. Routes are capped and they fill before the first storm, so reserve your spot early.",
      "Every Petawawa route runs on tractors. We stake driveways in the fall, run tractor-mounted blowers that throw snow clear instead of banking it, and cap each route so the machine is never far away mid-storm.",
    ],
    faqs: [
      {
        q: "What equipment clears Petawawa driveways?",
        a: "Tractors. We do not run plow trucks anywhere. Tractor-mounted snowblowers throw the snow clear of your driveway so it does not bank up across your lawn. Pembroke routes run on tractors too.",
      },
      {
        q: "Will my driveway be cleared in time for early parade timings?",
        a: "Petawawa routes are timed for base schedules. Contract driveways get priority passes through the storm and a final clean-up pass after.",
      },
      {
        q: "Do military members get a break on snow contracts?",
        a: "Yes, serving members, veterans, and military families get 10% off, and it applies to every service we offer. Just mention your service when you request a quote.",
      },
    ],
  },
  // Snow coverage is Petawawa-only, with Pembroke opening this season, so
  // snow local copy exists for exactly those two towns. Other towns' snow
  // combo pages are not generated (see serviceOfferedInArea).
  "snow-removal/pembroke": {
    intro: [
      "Our snow routes now cover Pembroke, and every Pembroke route runs on tractors. Pembroke snow has a habit of arriving wet and heavy off the river, the kind that wrecks backs and burns out little snowblowers. Our tractors do not care. Seasonal passes cover the driveway and apron at one flat rate, with walkway shovelling pass packs available for the older homes whose front steps face the street.",
      "Because this is the first Pembroke winter on our routes, spots are capped while we build the run. Reserve early and the city plow's windrow across your driveway mouth is included in every pass.",
    ],
    faqs: [
      {
        q: "Is PVS snow removal really available in Pembroke now?",
        a: "Yes, this is the first season our Petawawa snow routes reach Pembroke. Route spots are limited while we build the run, so early reservations get priority placement.",
      },
      {
        q: "What equipment clears Pembroke driveways?",
        a: "Tractors. Every Pembroke route is cleared by tractor, the same as Petawawa. We do not run plow trucks.",
      },
      {
        q: "Do you clear the plow windrow at the end of my Pembroke driveway?",
        a: "Every pass. The heavy berm the municipal plow leaves across the apron is part of the job, not an extra.",
      },
    ],
  },
};

export function getLocalCopy(
  serviceSlug: string,
  areaSlug: string
): LocalCopy | undefined {
  return localCopy[`${serviceSlug}/${areaSlug}`];
}
