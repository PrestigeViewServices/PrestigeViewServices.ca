# Decisions: the redesigned public site (ui_v2 preview)

Written for the owner and for whoever works on the site next. Plain words, no jargon.
Everything here is a private preview: every new page is switched OFF (`ready: false` in `lib/ui-v2.ts`) until the owner turns it on.

## What was built, in order

| Real address | New page file | Notes |
| --- | --- | --- |
| `/` | `app/(v2)/v2/page.tsx` | Seasonal house scene, real photos, house builder, reasons, services, before and after, veteran callout, service areas, questions, closing call |
| `/quote` | `app/(v2)/v2/quote/page.tsx` | Four guided questions, one at a time, answers saved on the device, ending in the site's own request form |
| `/services` | `app/(v2)/v2/services/page.tsx` | Every service, in three groups |
| `/services/<service>` | `app/(v2)/v2/services/[slug]/page.tsx` | All 19 service pages: the current page's words, search markup unchanged, with photos that open and true before and afters |
| `/contact` | `app/(v2)/v2/contact/page.tsx` | Uses the current callback form unchanged |
| `/service-areas` | `app/(v2)/v2/service-areas/page.tsx` | The list of towns |
| `/service-areas/<town>` | `app/(v2)/v2/service-areas/[area]/page.tsx` | All 9 town pages. See "Town pages" below |
| `/services/<service>/<town>` | `app/(v2)/v2/services/[slug]/[area]/page.tsx` | All 150 service-in-a-town pages. See "Town pages" below |
| `/faq` | `app/(v2)/v2/faq/page.tsx` | Same questions, same search markup |
| `/about` | `app/(v2)/v2/about/page.tsx` | The current About page's own words, with photos from the cleared list |
| `/our-work` | `app/(v2)/v2/our-work/page.tsx` | The photo system's gallery. See `docs/decisions/site-photos.md` |
| `/our-work/<category>` | `app/(v2)/v2/our-work/[category]/page.tsx` | All 9 galleries: the cleared photos of that service, true before and afters first |
| `/winter-packages` | `app/(v2)/v2/winter-packages/page.tsx` | New frame and photos around the current plan picker, request form, countdown, live map and portal preview, all unchanged |

Every new page imports its title, description, canonical address and Open Graph from the current page file, so they cannot drift. `tests/v2-site.test.ts` proves they are identical.

## The menu

Five items, in this order: Services, Snow removal, Our work, About, Contact.

- Services: what people come for.
- Snow removal (`/winter-packages`): the main product of the season and the first link in the current header.
- Our work: photos are the proof.
- About: who the crew is, veteran operated.
- Contact: for people who would rather talk.

The quote is not a menu item. It is the one sun-yellow button in the header. The phone number is a tap-to-call link beside it (icon only on small phones, hidden under 400 px where it would not fit, and always in the phone menu).

Everything else the current header and footer link to is still in the new footer (`lib/v2/footer-links.ts`); a test fails if a link goes missing.

## One yellow button

Sun yellow means "get a quote", and there is one on a screen: the header button, which stays in view as you scroll. Other quote links on a page (hero, house builder, closing call) are outlined, not filled. On the quote page the header button steps aside, and the yellow button is the form's own Next and Send.

## Veteran wording

The owner's brief says "veteran-owned". The site as published never says that: it says "veteran operated" and "Locally owned & veteran operated". The new pages use the published wording, from one file (`lib/v2/brand.ts`), in the header line on every page, the home page first screen, the veteran section and the footer. To change it everywhere, change that file. See CONFIRM below.

## The "#1" line

No bare "#1" or "fastest" claim is made. The home page reuses the current site's own heading, "Built to be the #1 snow removal company in town. Here is why.", with its six checkable reasons, word for word (a test compares them to `components/home/why-number-one.tsx`).

## The home scene

- Drawn in SVG in the logo colours (`components/v2/home/HouseScene.tsx`). One drawing serves the home scene and the house builder.
- It follows the real season using the month table the seasonal planner already uses (`lib/content/seasonal.ts`), on Ottawa Valley time (`lib/v2/season.ts`).
- Snow falls only when the site's own weather feed (`/api/site/weather`) says it is snowing now in Petawawa or Pembroke. It is asked for after the page loads, sits on top of the scene without taking room, and is not drawn at all when the visitor has "reduce motion" on.
- A preview device can add `?snow=1` to the home address to see the snow on a clear day. Nobody else can.
- The scene's box has a fixed shape at every width, so it cannot move the page as it loads.

## The house builder

- Nine parts: roofline lights, gutters, windows, siding, deck or patio, hedges, walkway and steps, lawn, driveway.
- Each part is a real button with its name and a pressed state. Each is at least 48 px both ways on a 320 px phone, and none overlap (tested).
- The same choices are offered again as a plain checklist under the list.
- The running list says what will be asked for in plain words. In winter the driveway, walkway and deck mean snow clearing; in other seasons they mean washing.
- No prices. "Get my quote" opens `/quote?parts=...`. Nothing is sent from the builder.
- Each part maps to a service on the request form's existing list (`SERVICE_OPTIONS`). Hedges have no line of their own on that list, so they tick "Something else" and the request text says "Trim the hedges and shrubs".

## The quote page and where requests go

This is the part that must not break. The site takes real requests today.

The owner asked for the CRM to come off the site (December 2026). So the rule is simple: **a request is sent only by the site's own request form** (`components/lead-form.tsx`, the Aurora form). The new pages never send one themselves.

I looked for another way for the guided questions to deliver a request and did not find one:

- No public address on the site files into the Leads Inbox except `/api/crm/request`. Leads are otherwise created only from the admin pages (`lib/lead-import.ts`, `app/admin/leads/new`).
- The Aurora form (`components/AuroraLeadForm.tsx`) is another company's signed page in a frame. Its embed is one fixed address and it reports only its height. It takes no answers from this site, so nothing can be filled in for the visitor. No parameters were guessed.

So no new pipeline was invented. What the new quote page does (`app/(v2)/v2/quote/page.tsx`, `components/v2/quote/QuoteFlow.tsx`, `lib/v2/quote-flow.ts`):

1. **Step 1, guided questions.** What do you need, a little about the property, when, anything else. They ask for no name, phone number, email or address. They send nothing: there is no network call in that code and a test fails if one is added.
2. They end in a short written request ("I would like a quote for: Window cleaning, Snow removal. ...") with a "Copy my request" button and a "Go to the request form" button. The screen says plainly that nothing has been sent yet.
3. **Step 2, the request form.** The same Aurora form as today is on the page for every visitor, with no condition around it. The visitor pastes the written request into its message box, or ignores the questions and just fills it in ("Skip to the request form" is at the top).

The new pages import nothing from the CRM (`lib/crm`, `components/crm-public`, `/api/crm`) and link to no customer hub, CRM quote or CRM pay page. Tests enforce both. The contact page and the snow passes page use the same `LeadForm`, unchanged.

Saved answers: kept in the browser's own storage under `pvs.quote`, with a version number, for up to 30 days. They come back after a reload, the Back button, or closing the tab. Nothing personal is in them. A save from the earlier version of this page (which kept a name and number) is dropped, not read. "Start over" clears them.

Back: the on-screen Back and the browser's Back both move one question back (each question has its own `#step` in the address), and keep the answers.

The trade-off, stated plainly: the visitor copies and pastes once. The alternative was a second way of taking requests, which is exactly what the owner asked to remove. If Aurora ever documents a way to pass answers into its form, the copy step can go.

## Analytics

The current request forms fire no analytics events of their own. Page views are counted by the root layout (Google Analytics, Meta Pixel, Vercel Analytics and the site's own `/api/track`), which wraps the new pages too. The new pages add no events and remove none. Because a preview page is served at the real address, a page view of the new quote page is recorded as `/quote`, the same as today.

## Photos

Every photo on the new pages comes from the photo system's cleared list (`lib/photos/manifest.ts`). The pages never name a photo file: they pick by name in `components/v2/photos.tsx`, or by service in `lib/v2/service-photos.ts`. A photo that is not on the cleared list cannot be shown, and a test fails if one is named anywhere else. Photos that may never be shown are in one list only, `lib/photos-private.ts`. How a photo is cleared: `docs/decisions/site-photos.md`.

- The photo strips on the home and About pages, and the photos on each service page, open in the shared viewer.
- The home page shows the one true pair that lines up well enough to wipe, with the shared reveal.
- A service page shows a before and after only when there is a true pair of that service's own work. A service with no photos of its own borrows from the nearest one, and the heading says whose jobs they are.
- "Get this done at my home" opens `/quote?service=...` on the first question with that service ticked. A service with no line of its own on the list (hedges, junk removal) ticks "Something else" and is named in the written request.

## The snow passes page

Prices and requests on `/winter-packages` are not re-typed anywhere. The new page renders the current page's own `PackageSelector`, `LeadForm`, `OfferCountdown`, `LiveFleetMapSection`, `PortalShowcase` and `EquipmentByTown`. The words around them and the search-engine markup are copied from the current page, and a test compares them with it character for character. The only customer link is the one the current site already has: the Customer Portal page and the Aurora portal login.

Those reused parts still wear the current design, so the page mixes the two looks in the middle. That is the honest cost of not touching prices.

## Service pages

- Each of the 19 services has its own line in `lib/ui-v2.ts`, so each can be switched on alone.
- The page list, title, description, canonical address and Open Graph are the current page's own functions. The search markup is the same lines (a test compares them). The current page prints its questions markup twice; the new one prints it once.
- The snow pages keep the current equipment, live map and portal parts, unchanged.

## Town pages

Three groups, 168 addresses: 9 towns, 9 galleries, 150 service-in-a-town pages. `tests/v2-towns.test.ts` renders every one, current and new, and compares them.

- Title, description, canonical address, Open Graph and structured data are the same at every address. No link of the current page is lost.
- In `lib/ui-v2.ts` the towns and galleries have one "/*" line each. The service-in-a-town pages have one "/*" line per service. A single "/services/*" line would also cover the 19 service pages, so switching on the town pages would switch those on too.
- The words come from the current content files. Nothing was written for a town.
- Photos are not sorted by town, and the pages say so.

### Pages that need real local words

These are short on purpose. Filling them with general text would make them the same page nine times.

- Town pages with no local notes and no questions: Cobden, Arnprior, Eganville.
- 106 of the 150 service-in-a-town pages have no words of their own for the town. That is every service in those three towns, and in the other six every service except window cleaning, gutter cleaning, pressure washing, house washing, lawn mowing, hedge trimming and landscaping (plus snow removal in Petawawa and Pembroke).

What helps most, per town: which streets or areas you really work in, what is different about the houses and yards there, one job done there with a photo, and one question people there ask.

## Not done, and why


- The two video clips on the current window cleaning page are left off the new one. They are stored on another service and could not be opened from here to look at, and nothing goes on a new page unseen.
- Reviews: no reviews are stored in the site's code, so none are shown. The home page links to the Google reviews page and to `/reviews`.

## CONFIRM (the owner decides)

1. **"Veteran-owned" or "veteran operated"?** The published wording is used. Say the word and it changes in one file.
2. **Bare "#1" claim** needs proof before it is published: Google rating against competitors, storm clearing times.
3. **The guided questions end in a copy and paste** into the Aurora form, because that form cannot be filled in from outside. Confirm that is acceptable, or ask Aurora whether their form can take answers.
4. **The window cleaning clips:** look at both, then say if they should go on the new page.
5. **Holiday lights and hedge trimming** are offered in the house builder because the request form and the services list already offer them. Confirm both are still sold.
6. **"My account" in the footer** (`/account`, the club page) is kept because the current footer has it. Say if it should go with the CRM.
7. **"Hundreds of homes"** on the About page is the current page's own sentence, kept as written. Confirm it is still true.
