/**
 * FAQ items grouped by surface. Each item renders both as visible accordion
 * content AND as FAQPage JSON-LD so Google can show rich snippets in search
 * results. Keep questions short, scannable, and locally-flavoured.
 */
export type FaqItem = {
  q: string;
  a: string;
};

export const homeFaqs: FaqItem[] = [
  {
    q: "What areas of the Ottawa Valley does Prestige View Services cover?",
    a: "We're based in Petawawa and run regular crews across Pembroke, Deep River, Chalk River, Cobden, Renfrew, Arnprior, and Eganville. If your address is in the Valley, give us a call, we'll let you know the next available visit.",
  },
  {
    q: "Do you offer recurring lawn or snow plans, or just one-off jobs?",
    a: "Both. Most Petawawa and Pembroke customers go with a recurring plan (weekly or bi-weekly mowing in summer, seasonal snow contracts in winter) for the better pricing and locked-in slot. One-off jobs are welcome too.",
  },
  {
    q: "How fast can I get a quote?",
    a: "Free quotes are returned within one business day, often the same day. Use the Get a Free Quote button or call (613) 334-5858.",
  },
  {
    q: "Are you insured?",
    a: "Yes, every PVS crew is fully insured for both residential and small commercial work across the Ottawa Valley.",
  },
  {
    q: "Can I bundle multiple services?",
    a: "Yes, and you should. Bundling window cleaning, gutter cleaning, and pressure washing on the same visit saves on the trip charge. Snow contracts can roll over to lawn care in spring on a single account.",
  },
  {
    q: "How do I pay?",
    a: "We accept e-transfer, credit card, and cheque. Recurring customers are invoiced after each visit; one-off jobs are paid on completion.",
  },
];

export const serviceFaqs: Record<string, FaqItem[]> = {
  "hedge-trimming": [
    {
      q: "When is the best time to trim hedges in the Ottawa Valley?",
      a: "For cedars, late spring after the first flush of growth and again in mid-summer if you want razor-sharp lines all season. Flowering shrubs like lilacs get trimmed right after they bloom so you don't cut off next year's flowers. We schedule each visit to suit the plant.",
    },
    {
      q: "How much can you cut off an overgrown hedge?",
      a: "Cedars generally tolerate about a third of the green growth in one season. Cutting into bare wood usually stays bare, so badly overgrown hedges come back in stages over two or three visits. We'll tell you honestly what one visit can and can't fix.",
    },
    {
      q: "Do you take away the clippings?",
      a: "Always. Tarps go down before the first cut, and everything is raked, bagged, and hauled away. The area under the hedge is left cleaner than we found it.",
    },
    {
      q: "Can you shape shrubs and small trees too?",
      a: "Yes. Spireas, junipers, dogwoods, and small ornamental trees all get shaped on the same visit. Anything requiring a chainsaw at height we'll refer to an arborist, and we'll tell you that upfront.",
    },
    {
      q: "How much does hedge trimming cost?",
      a: "It depends on length, height, and how overgrown the hedge is. Text us a couple of photos and you'll have a written quote within one business day, no site visit needed for most jobs.",
    },
  ],
  "landscaping-services": [
    {
      q: "What size of landscaping projects do you take on?",
      a: "The sweet spot is one-crew projects: garden bed refreshes, mulching, edging, seasonal planting, sod patches, and interlock work from walkway and patio rebuilds to single-stone repairs. We handle the tear-out, base compaction, and paver install ourselves. Full yard redesigns still belong with a design-build contractor, and we'll say so if that's what your project needs.",
    },
    {
      q: "Do I need a design or drawings first?",
      a: "No. For the projects we take on, a photo of the space and a conversation about what you want is enough. You get a one-page written scope, not a design bill.",
    },
    {
      q: "What does a typical bed refresh include?",
      a: "Weeding and clearing out the old material, cutting a crisp spade edge, landscape fabric where it makes sense, fresh mulch, and new plants if you want them. Most front-yard refreshes are done in a single day.",
    },
    {
      q: "Can you fix a heaved or sunken paver walkway?",
      a: "Usually, yes. We lift the affected pavers, re-level the base, and re-set them with fresh joint sand. It's a fraction of the cost of replacing the walkway.",
    },
    {
      q: "What plants survive Ottawa Valley winters?",
      a: "We plant for zone 4 and for the sandy soils common around Petawawa: cedars, spireas, potentilla, daylilies, hostas, and hardy perennials that come back reliably. We'll steer you away from anything that won't make it to spring.",
    },
    {
      q: "Do you offer maintenance after the project?",
      a: "Yes, and it's the easy part: add your beds to a lawn care plan and the crew keeps the edges crisp and the weeds down all season.",
    },
  ],
  "window-cleaning": [
    {
      q: "How often should I have my windows cleaned in Petawawa or Pembroke?",
      a: "Twice a year is the sweet spot, once in spring after pollen drops and once in fall after the leaves come down. Homes near gravel roads or with mature trees often benefit from quarterly cleaning.",
    },
    {
      q: "Do you clean both inside and outside?",
      a: "Yes. Interior + exterior is the default booking. Exterior-only is available if you'd rather handle the inside yourself.",
    },
    {
      q: "What's the streak-free guarantee?",
      a: "If you see a streak after we leave, call within 48 hours and we come back at no charge. Simple.",
    },
    {
      q: "Do I have to be home?",
      a: "Not for an outside clean, as long as we can get around the house. For the inside, someone needs to let us in.",
    },
    {
      q: "Can you clean upstairs windows?",
      a: "Yes. The crew works from a ladder and cleans the glass by hand with a mop and squeegee, the same way as the ground floor.",
    },
    {
      q: "Can you get rid of the fog between the panes?",
      a: "No, and be careful of anyone who says yes. Fog between the panes means the seal has failed, so the moisture is inside the unit. A window company can tell you if the glass can be replaced.",
    },
  ],
  "lawn-mowing": [
    {
      q: "Weekly or bi-weekly, which should I pick?",
      a: "Weekly is better for healthy turf and crisp lines. Bi-weekly is fine for slower-growing lawns or drier July weeks. Most Petawawa & Pembroke customers run weekly May to June and switch to bi-weekly July to August.",
    },
    {
      q: "Do you do edging and cleanup?",
      a: "Always, every visit includes string-trim, hard-edge, and a blow-clean of walkways and the drive. No extra charge.",
    },
    {
      q: "What happens if it rains on my scheduled day?",
      a: "We reschedule to the next clear day on your route, usually within 24 to 48 hours. You'll get a heads-up text.",
    },
    {
      q: "What should I do before you arrive?",
      a: "Pick up toys, hoses and dog waste, and unlock the gate. The less there is to stop for, the better the cut.",
    },
    {
      q: "Does the visit include hedges or weeding the beds?",
      a: "No. A visit covers mowing, trimming, edging and blowing the walks clean. Hedge trimming and bed work can be added to your account.",
    },
    {
      q: "When does the mowing season start?",
      a: "When the grass does, usually in May. Get on the list in late winter or early spring so your yard has a place on the route.",
    },
  ],
  "snow-removal": [
    {
      q: "How do seasonal snow contracts work in the Ottawa Valley?",
      a: "One flat winter rate covers unlimited qualifying storms from November through April. Salt, walkways and, on some packages, the city plow's ridge are add-ons.",
    },
    {
      q: "How fast will my driveway be cleared?",
      a: "It depends on your package. Bronze is done within 24 hours of the storm, Silver within 12, Gold within 10 and Platinum within 8. Gold gets a night pass and a day pass.",
    },
    {
      q: "Do you salt or sand?",
      a: "Salt is a separate add-on, not part of any snow package. If you add walkway clearing, grit on icy days comes with it.",
    },
    {
      q: "Which towns do you clear?",
      a: "Petawawa and Pembroke. Other towns are not on our snow routes yet.",
    },
    {
      q: "Do you clear the ridge the city plow leaves?",
      a: "It is included with Gold and Platinum. On Bronze and Silver you can add it.",
    },
    {
      q: "Can I still join in the middle of winter?",
      a: "Sometimes. It depends on whether the route near you has room. Send your address and we will tell you straight.",
    },
    {
      q: "Do you clear commercial lots?",
      a: "Not this winter. Our snow routes are for homes.",
    },
  ],
  "gutter-cleaning": [
    {
      q: "When should I clean my gutters in Pembroke / Petawawa?",
      a: "Late October or early November (after most leaves drop) is the biggest one. A second clean in early spring catches winter debris before the first heavy rain.",
    },
    {
      q: "Do you hand-clean or just blow them out?",
      a: "Hand-cleaned, downspouts flushed, and we leave you a quick visual inspection of any gutter that needs re-securing.",
    },
    {
      q: "Do you do gutter guards or repairs?",
      a: "Yes, minor re-fastening is included. Larger repairs or guard installs are quoted separately.",
    },
    {
      q: "How do I know my gutters are full?",
      a: "Water running over the edge in the rain, plants growing out of the top, or a downspout that stays dry in a storm. If you have trees near the roof, assume they need it at least once a year.",
    },
    {
      q: "What happens to the leaves and muck?",
      a: "It goes into bags, not onto your lawn or beds, and it leaves with us.",
    },
    {
      q: "Will clean gutters stop ice dams?",
      a: "They help, because meltwater can get away instead of freezing at the edge. Ice dams also come from heat escaping through the roof, so if you get them every year, have the attic insulation looked at too.",
    },
  ],
  "pressure-washing": [
    {
      q: "Pressure or soft wash, what's the difference?",
      a: "Pressure for hard surfaces (driveway, walkway, patio). Soft wash for siding, soffits, and decks where high pressure would damage the finish. We pick the right one per surface.",
    },
    {
      q: "Is the cleaner safe for plants and pets?",
      a: "Yes, we use eco-friendly, biodegradable solutions and rinse plantings thoroughly before and after.",
    },
    {
      q: "Will it damage my interlock or deck?",
      a: "Not when the pressure suits the surface. Interlock gets a lighter pass so the joint sand stays put, and wood gets low pressure with the right cleaner.",
    },
    {
      q: "Will oil stains come out?",
      a: "Most will fade a lot. Old, deep oil in bare concrete may leave a shadow. Send a photo and we will tell you what to expect.",
    },
    {
      q: "What should I move first?",
      a: "Cars off the driveway, and anything fragile off the deck or patio. The crew can shift ordinary furniture and planters.",
    },
    {
      q: "Can you wash before I stain my deck?",
      a: "Yes, and it is the right order. Let the wood dry fully before you stain, which usually takes a few dry days.",
    },
  ],
  "fall-cleanup": [
    {
      q: "When should I book a fall cleanup in the Ottawa Valley?",
      a: "Late October into November, after most leaves are down but before the first staying snow. Routes fill quickly once the maples let go, so booking in September or early October guarantees your spot.",
    },
    {
      q: "What's included in a PVS fall cleanup?",
      a: "Full leaf and debris removal from the lawn and beds, a final cut at winter height, perennial and bed cut-back, and hauling everything away. Add a fall gutter cleaning on the same visit and the whole property is winter-ready in one stop.",
    },
    {
      q: "Why does a fall cleanup matter for my lawn?",
      a: "A leaf mat left over winter smothers grass and invites snow mould, and long grass under snow does the same. Cleared turf cut to the right height comes back greener and weeks earlier in spring.",
    },
    {
      q: "Can you combine fall cleanup with my snow contract?",
      a: "Yes, and it's the natural pairing: the same visit that winterizes the yard is when we stake your driveway for the winter routes. Most seasonal snow customers add the cleanup to the same account.",
    },
    {
      q: "What if more leaves fall after you have been?",
      a: "Oaks and some maples hold on late. If you have them, ask for a second pass when you book and we will put it in the quote.",
    },
  ],
  "spring-cleanup": [
    {
      q: "When's the best time for a spring cleanup in the Ottawa Valley?",
      a: "As soon as the ground has thawed and most of the snow is gone, usually mid-April to early May in Petawawa and Pembroke. Earlier is better since it sets up a healthier first mow.",
    },
    {
      q: "What's included in a spring cleanup?",
      a: "Winter debris and leaf removal, bed edging and cleanup, a first cut, blow-down of walkways and the drive, and full hauling. We leave the property ready for the mowing season.",
    },
    {
      q: "Do I need a spring cleanup if I already have a lawn-mowing plan?",
      a: "Usually yes for the first visit, the winter mess is more than a regular mow can handle. After that, your recurring lawn plan takes over.",
    },
    {
      q: "Why not come as soon as the snow melts?",
      a: "Because soggy ground ruts and packs down under feet and machines. Waiting until it firms up saves the lawn.",
    },
    {
      q: "Can you aerate or seed on the same visit?",
      a: "Often, yes. Spring is a good time for both. Mention it when you ask for a quote so we can plan it in.",
    },
  ],
  "aeration": [
    {
      q: "When should I aerate my lawn?",
      a: "Spring or fall, when the lawn is actively growing. Fall is often best in the Ottawa Valley, the lawn recovers fast and aeration sets up healthier turf for next year.",
    },
    {
      q: "How often do I need to aerate?",
      a: "Once a year for most lawns. High-traffic yards (kids, pets, heavy clay soils) benefit from twice a year.",
    },
    {
      q: "Should I overseed after aerating?",
      a: "If your lawn has thin spots, yes, the aeration holes are perfect for seed-to-soil contact. We usually book both on the same visit.",
    },
    {
      q: "What do I do with the little plugs on the lawn?",
      a: "Leave them. They break up in the rain and the mower within a couple of weeks and go back into the soil.",
    },
    {
      q: "What should I do before you come?",
      a: "Water the lawn the day before if it has been dry, and flag sprinkler heads, dog fences and shallow wires.",
    },
  ],
  "dethatching": [
    {
      q: "What's thatch and why does it matter?",
      a: "Thatch is the dead-grass layer that builds up between your soil and the green blades. A thick layer blocks water, air, and nutrients. Dethatching opens the lawn back up.",
    },
    {
      q: "When should I dethatch?",
      a: "Early spring (before the first big push of growth) or early fall. Avoid mid-summer heat.",
    },
    {
      q: "How do I check for thatch?",
      a: "Cut a small wedge out of the lawn and look at the side. Between the green and the soil there is a brown, spongy layer. If it is thicker than about half an inch, it is worth removing.",
    },
    {
      q: "Will my lawn look bad afterwards?",
      a: "For a little while, yes. It looks thin and a bit ragged at first. It fills in over the next few weeks, faster if you overseed.",
    },
    {
      q: "Dethatching or aeration, which do I need?",
      a: "Dethatching removes a mat of dead grass on top. Aeration opens up packed soil underneath. A spongy lawn points to thatch, and hard ground points to aeration. Some lawns need both.",
    },
  ],
  "overseeding": [
    {
      q: "What's overseeding?",
      a: "Spreading new seed over an existing lawn to thicken thin spots, repair damage, and improve colour. Best done after aeration so the seed reaches soil.",
    },
    {
      q: "How long until I see new grass?",
      a: "7 to 14 days for germination, full coverage in about 4 to 6 weeks. Watering matters, we leave you a simple plan.",
    },
    {
      q: "How often should I water new seed?",
      a: "Lightly and often, so the top of the soil stays damp until it sprouts. Then less often and deeper. We leave you a simple plan.",
    },
    {
      q: "When can I mow after seeding?",
      a: "Wait until the new grass is about three inches tall, and take only a little off the first time.",
    },
    {
      q: "Can I overseed in summer?",
      a: "It is the hardest time. Seed dries out quickly in the heat. Early fall is the best window and spring is second.",
    },
  ],
  "property-maintenance": [
    {
      q: "What's a property maintenance plan?",
      a: "One recurring schedule that bundles your mow, edge, cleanup, and seasonal switch-overs (e.g. spring cleanup to mowing to snow contract) under one account and one bill.",
    },
    {
      q: "Can I add window cleaning or pressure washing to it?",
      a: "Yes, most Petawawa and Pembroke customers add a spring window-and-gutter package plus a mid-summer pressure wash. We coordinate so trips and pricing both work in your favour.",
    },
    {
      q: "Can I start in the middle of the year?",
      a: "Yes. We start with whatever is in season and add the rest as it comes around.",
    },
    {
      q: "I rent the property out. Can you deal with it while I am away?",
      a: "Yes. That is one of the main reasons people choose a plan. You have one contact, and the outside of the property is looked after on a schedule.",
    },
    {
      q: "Can snow be part of the plan?",
      a: "Yes, for homes in Petawawa and Pembroke. Salt is a separate add-on.",
    },
  ],
  "house-washing": [
    {
      q: "What's the difference between house washing and pressure washing?",
      a: "House washing is a soft-wash technique that uses low pressure plus a cleaning solution, safe for siding, soffits, and stucco. Pressure washing uses high pressure for hard surfaces like driveways and patios.",
    },
    {
      q: "Will it damage my siding or plants?",
      a: "No, soft wash is specifically designed for siding. We pre-rinse plantings, use plant-safe cleaners, and rinse again after.",
    },
    {
      q: "How often should I wash my home exterior?",
      a: "Every 1 to 3 years for most Ottawa Valley homes. Wooded lots and homes near gravel roads benefit from yearly washes.",
    },
    {
      q: "Will the algae come back?",
      a: "In time, on the shaded side. A soft wash kills it instead of smearing it around, so it stays away for seasons rather than weeks.",
    },
    {
      q: "What should I do before you wash the house?",
      a: "Close the windows and doors, move anything fragile away from the walls, and tell us about any leaks or loose siding.",
    },
  ],
  "property-touch-ups": [
    {
      q: "What counts as a property touch-up?",
      a: "Small exterior fixes that aren't worth booking a tradesman for, re-seating a loose downspout, replacing a worn weatherstrip, touching up paint, re-fastening trim. Goes on the same visit as a window or gutter clean.",
    },
    {
      q: "How do I know if my touch-up qualifies?",
      a: "Send a photo via the contact form and we'll confirm before booking. Anything bigger we'll refer to a trusted local trade.",
    },
    {
      q: "Can you do it while you are here for something else?",
      a: "Yes, and it is the easiest way. Send the list with your window, gutter or washing request.",
    },
    {
      q: "What will you not do?",
      a: "Electrical, plumbing, structural work and full paint jobs. Those need the right trade, and we will tell you before you book.",
    },
    {
      q: "Is there a minimum number of items?",
      a: "Send us the list, even if it is one thing. If it makes more sense to add it to another visit, we will suggest that.",
    },
  ],
  "junk-removal": [
    {
      q: "Can I get same-day junk removal in Petawawa or Pembroke?",
      a: "Often yes, same-day depends on the route, but next-day is almost always possible. Send photos via the contact form for the fastest quote.",
    },
    {
      q: "What can you take?",
      a: "Appliances, furniture, yard debris, renovation waste, and most household items. We don't take hazardous waste, paint, or anything regulated for disposal.",
    },
    {
      q: "Where does the junk go?",
      a: "Donation-eligible items go to local charities. Recyclable materials go to the appropriate depot. The rest goes to the transfer station, we keep landfill volume as low as we can.",
    },
    {
      q: "Do I need to bring it to the curb?",
      a: "No. We carry it out from where it is. Tell us about stairs and tight corners so we send the right crew.",
    },
    {
      q: "How is the price worked out?",
      a: "Mostly by how much space it takes in the trailer, then weight and how hard it is to get to. Send photos and we will quote it.",
    },
  ],
  "property-cleanouts": [
    {
      q: "How long does a property cleanout take?",
      a: "Most single-family cleanouts (garage, basement, estate) are done in a day. Larger or multi-trip jobs are quoted by the volume.",
    },
    {
      q: "Do you sort items before disposal?",
      a: "Yes, donations and recycling are separated and routed before anything heads to the transfer station. Itemized receipt available on request.",
    },
    {
      q: "What should I do before you come?",
      a: "Take out or label everything you are keeping, and check drawers and boxes for papers, photos and cash. Once it is loaded, it is hard to get back.",
    },
    {
      q: "Do I have to be there?",
      a: "It helps at the start, so you can show us what stays. If you live out of town, tell us and we will work out a plan with you.",
    },
    {
      q: "Is there anything you cannot take?",
      a: "Hazardous waste, paint and anything regulated for disposal. We will point those out so you can arrange the right drop-off.",
    },
  ],
  "seasonal-snow-contract": [
    {
      q: "What's covered under a seasonal snow contract?",
      a: "Unlimited qualifying storms from November through April for one flat winter rate. That covers the driveway and apron, with walkways on every visit if you add them. Gold and Platinum also get priority routing.",
    },
    {
      q: "When should I sign up?",
      a: "The best time is before the first snowfall, usually September or October in the Ottawa Valley. Routes are capped, so a mid-season spot is possible only where a route still has room. Ask and we will tell you straight.",
    },
    {
      q: "What if it's a mild winter?",
      a: "The flat rate is the trade-off for guaranteed service in heavy years. Most Petawawa and Pembroke winters land in our favour for the customer, but the peace of mind is the real value.",
    },
    {
      q: "What is the difference between the packages?",
      a: "How much snow sends us out, how fast we finish and whether the city plow's ridge is included. Bronze is one pass within 24 hours after the storm. Platinum starts at 3 cm and is done within 8 hours. The full comparison is on our winter packages page.",
    },
    {
      q: "Is salt included?",
      a: "No. Salt is a separate add-on with every package.",
    },
  ],
  "walkway-clearing": [
    {
      q: "Do I need walkway clearing if I already have a snow contract?",
      a: "It's an add-on. Plowing handles the drive; walkway clearing covers steps, front walks, and entries, shovelled by hand on the same visit.",
    },
    {
      q: "Do you salt or sand?",
      a: "Grit on icy days is included with walkway clearing. Salt is a separate add-on, for the walkway or the driveway.",
    },
    {
      q: "Do you shovel right up to the door?",
      a: "Yes. Front walk, steps and entry, by hand.",
    },
    {
      q: "Can you do my deck or side door too?",
      a: "Tell us which paths and doors you use and we will put them in the quote.",
    },
    {
      q: "Which towns do you cover?",
      a: "Petawawa and Pembroke, the same as our snow routes.",
    },
  ],
};
