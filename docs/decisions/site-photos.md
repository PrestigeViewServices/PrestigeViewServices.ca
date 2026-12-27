# Site photos: the audit and the decisions

Scope: every image under `public/images/beforeafter`, `careers`, `crew`,
`fleet` and `gallery`. 208 files. Each one was opened and looked at, at full
size where a plate, a number or a face was in doubt. The result is
`lib/photos/manifest.ts`, which is the only list the new design shows
photos from.

The owner's rule, word for word:

> Real PVS photos only. No plates, house numbers, children or customer
> details without permission.

No image file was edited, blurred, moved or deleted. No stock or generated
image was added.

## The numbers

| | Files |
| --- | --- |
| Looked at | 208 |
| Cleared to show (`PHOTOS`) | 155 |
| Excluded (`EXCLUDED`) | 41 |
| Held until a commercial client says yes (`HELD`) | 7 |
| Same picture as a cleared one (`DUPLICATES`) | 5 |

Excluded, by reason: 22 house number, 16 licence plate, 1 customer details,
2 not a real photo.

How strictly the rule was read:

- **Plates.** A photo is excluded when a licence plate can be seen as a
  plate, even when the characters cannot be read. A plate that has already
  been blurred in the file is fine.
- **House numbers.** Excluded when any digit can be read, including a
  number that is partly cut off.
- **People.** Crew at work are staff and stay. No photo shows a customer's
  face. One photo shows a passer-by who may be a minor; it is excluded.
- **Customer details.** A route map with customer stops is excluded.
  A commercial client's sign is a customer detail too, but that client may
  well be happy to be shown, so those seven photos are held, not excluded.
- Reasons below never repeat the plate, the digits or the street.

## Live privacy items

These are on the public site today. The new design does not use them, but
the old pages still do, and those pages are not this work's to change.
Each one needs the owner's call: get permission, swap the photo, or take
it down.

1. **A full street address.** `gallery/snow-removal/tractor-cleared-driveway-bluebird-day.webp`
   shows the number and street name lettered above the garage. It is on
   `/quote`, `/fall-winter`, `/live-map`, the winter package picker and
   `/our-work/snow-removal`. A clean replacement of the same scene is
   `tractor-cleared-driveway-sun-route-marker.webp`, where the lettering
   cannot be read.
2. **House number in the home page hero.** `gallery/snow-removal/tractor-snowblowing-sunrise-residential.webp`
   is in the home hero, on `/request-service`, `/live-map` and the snow
   coverage cards on the service area pages. `tractor-snowblowing-dawn-residential.webp` is the
   same house from an angle that hides the number.
3. **House numbers in the home page before and after.** Both interlock
   walkway photos in the home "before and after" slider show the house
   number, and so do other photos of that job on the home page and
   `/our-work/landscaping`.
4. **A fully readable trailer plate.** `gallery/junk-removal/junk-job-03.jpg`
   is on `/our-work/junk-removal` and `/winter-work`.
5. **Customer stops on a map.** `gallery/snow-removal/tractor-cab-route-tablet.webp`
   (home page action shots, the winter fleet showcase,
   `/our-work/snow-removal`) shows the route tablet with stops marked on
   named streets.
6. **Placeholders shown as results.** `/services/house-washing` shows
   `beforeafter/house-before.jpg` and `house-after.jpg` in a slider under
   the words "real Petawawa & Pembroke soft-wash results". They are plain
   colour panels with the word placeholder on them, not photos. A real
   pair now exists (see "True pairs").
7. **More house numbers and plates** on the home page strip, `/contact`,
   `/fall-winter`, a guide, and the window, gutter, lawn, landscaping and
   snow galleries. Every one is in the table below with where it is used.
8. **Seven commercial clients' signs** in `/our-work/window-cleaning`. See
   "Held".
9. **Before and after pairs that are not the same view.** None of the three
   pairs in the home page slider is a true same-view pair: the walkway
   photos face opposite ways, the pool photos show different sides of the
   pool, and the two window photos are both of clean glass. The new design
   does not reuse them as pairs.

## Excluded

| Photo | Reason | Where it is live today |
| --- | --- | --- |
| `beforeafter/house-after.jpg` | Placeholder colour panel with the word placeholder on it, not a photo | `app/services/[slug]/page.tsx` |
| `beforeafter/house-before.jpg` | Placeholder colour panel with the word placeholder on it, not a photo | `app/services/[slug]/page.tsx` |
| `crew/crew-support-truck.webp` | Front licence plate of the truck is partly readable | `components/home/crew-strip.tsx` |
| `gallery/gutter-cleaning/crew-ladder-gutters.jpg` | House number readable on the door glass and on the plaque beside it | `app/contact/page.tsx`, `lib/content/work-categories.ts` |
| `gallery/gutter-cleaning/gutter-flush-stone-two-storey-home.webp` | House number readable beside the garage | `lib/content/work-categories.ts` |
| `gallery/gutter-cleaning/gutter-job-09.jpg` | Rear plate of a parked car is visible (out of focus) | not used |
| `gallery/gutter-cleaning/harnessed-tech-flushing-roof-gutters.webp` | Front plate of a parked SUV is visible (not legible) | `lib/content/gallery.ts`, `lib/content/work-categories.ts` |
| `gallery/junk-removal/junk-job-03.jpg` | Trailer licence plate is fully readable | `lib/content/winter-work.ts`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-after-charcoal-border.webp` | House number readable on the plaque by the door | `components/home/fresh-from-field.tsx`, `lib/content/gallery.ts`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-after-wide.webp` | House number readable on the plaque on the brick wall | `components/home/before-after-section.tsx`, `components/home/fresh-from-field.tsx`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-before-old-pavers.webp` | House number readable beside the front door | `components/home/before-after-section.tsx`, `components/home/fresh-from-field.tsx`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-compacting-crew.webp` | House number readable beside the front door | `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-excavation-sand-base.webp` | Part of the house number plaque and a name-style sign by the door are in frame | `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-laying-pavers.webp` | Rear plate of a neighbour's car is visible (not legible) | `components/home/action-shots.tsx`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-plate-compactor-base.webp` | Front plates of parked neighbour vehicles are visible (not legible) | `components/home/action-shots.tsx`, `components/home/fresh-from-field.tsx`, `lib/content/work-categories.ts` |
| `gallery/landscaping/interlock-walkway-polymeric-sand-finish.webp` | Last digit of the house number is readable at the left edge | `lib/content/work-categories.ts` |
| `gallery/lawn-mowing/aerial-drone-property.jpg` | Rear plate of a PVS truck is visible | `lib/content/work-categories.ts` |
| `gallery/lawn-mowing/fresh-cut-front-lawn-brick-home.webp` | House number readable on the brick beside the door light | `lib/content/work-categories.ts` |
| `gallery/lawn-mowing/lawn-job-02.jpg` | Rear plate of the truck is fully readable | not used |
| `gallery/lawn-mowing/lawn-job-06.jpg` | House number readable beside the garage | not used |
| `gallery/pressure-washing/pressure-job-02.jpg` | House number readable above the garage door | not used |
| `gallery/pressure-washing/pressure-job-03.jpg` | House number readable beside the front door | not used |
| `gallery/pressure-washing/pressure-job-08.jpg` | House number readable beside the front door | not used |
| `gallery/snow-removal/aerial-tractor-leaving-cleared-driveway.webp` | Rear plate of the pickup in the driveway is visible (not legible) | `lib/content/work-categories.ts` |
| `gallery/snow-removal/crew-shovelling-walkway-front-door.webp` | Rear plate of the parked SUV is visible (not legible) | `lib/content/work-categories.ts` |
| `gallery/snow-removal/pvs-truck-commercial-lot-night.webp` | Front plate of the truck is visible, and the commercial client's signs are readable | not used |
| `gallery/snow-removal/snow-job-03.jpg` | Front plate of a truck is visible (not legible) | not used |
| `gallery/snow-removal/snow-job-09.jpg` | Rear plate of a parked car is visible (not legible) | not used |
| `gallery/snow-removal/snow-job-10.jpg` | House number visible beside the garage | not used |
| `gallery/snow-removal/snow-job-11.jpg` | House number readable beside the garage | not used |
| `gallery/snow-removal/snow-job-12.jpg` | Rear plate of a parked SUV is visible (not legible) | not used |
| `gallery/snow-removal/snow-job-13.jpg` | Full street address (number and street name) is lettered above the garage | not used |
| `gallery/snow-removal/tractor-blade-clearing-driveway-blue-sky.webp` | Rear plate of a parked car is visible (not legible) | `lib/content/work-categories.ts` |
| `gallery/snow-removal/tractor-cab-route-tablet.webp` | The cab tablet shows the route map with customer stops marked on named streets | `components/home/action-shots.tsx`, `lib/content/fleet.ts`, `lib/content/work-categories.ts` |
| `gallery/snow-removal/tractor-cleared-driveway-bluebird-day.webp` | Full street address (number and street name) is lettered above the garage | `app/fall-winter/page.tsx`, `app/quote/page.tsx`, `app/live-map/page.tsx`, `components/winter/package-selector.tsx`, `lib/content/work-categories.ts` |
| `gallery/snow-removal/tractor-night-holiday-lights-house.webp` | Front plate of a parked pickup is visible | `lib/content/work-categories.ts` |
| `gallery/snow-removal/tractor-snowblowing-sunrise-residential.webp` | House number readable beside the garage | `app/request-service/page.tsx`, `app/live-map/page.tsx`, `components/home/hero.tsx`, `lib/content/work-categories.ts`, `lib/content/snow-coverage.ts` |
| `gallery/window-cleaning/cape-cod-home.jpg` | House number readable above the front door, and the edge of a car plate is in frame | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/heritage-home-bay-window-clean.webp` | House number readable on the plaque by the door | `app/fall-winter/page.tsx`, `lib/content/guides.ts`, `lib/content/gallery.ts`, `lib/content/work-categories.ts` |
| `gallery/window-cleaning/residential-home-exterior.jpg` | House number readable beside the garage | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/two-storey-porch-home-clean-windows.webp` | House number readable on the porch, and a passer-by who may be a minor is on the street | `lib/content/work-categories.ts` |


## Held

A commercial client's name can be read. Nothing private about a home, but
it is still a customer detail, so these stay out until the owner confirms
the client is happy to be shown. To release one, move its entry from
`HELD` to `PHOTOS` in `lib/photos/manifest.ts` with an honest alt text.

| Photo | What is readable | Where it is live today |
| --- | --- | --- |
| `gallery/window-cleaning/aw-drive-thru.jpg` | Restaurant sign readable | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/aw-exterior-rain.jpg` | Restaurant sign readable | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/downtown-storefront-sip-social.webp` | Storefront sign readable | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/neighbours-storefront.jpg` | Store sign readable | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/pembroke-victorian-home.jpg` | Law office sign readable | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/petro-canada-storefront.jpg` | Gas station sign readable through the glass; also shows a young-looking crew member | `lib/content/work-categories.ts` |
| `gallery/window-cleaning/star-set-jewellers.jpg` | Store sign readable | `lib/content/work-categories.ts` |


## Kept after a closer look

| Photo | Note |
| --- | --- |
| `fleet/crew-group-tractors-shop.webp` | Truck plate is already blurred in the file |
| `gallery/gutter-cleaning/gutter-clean-run.jpg` | File name says clean, the photo shows debris |
| `gallery/gutter-cleaning/gutter-debris-before.jpg` | File name says before, the gutter is mostly clean |
| `gallery/gutter-cleaning/gutter-job-04.jpg` | The word After is printed on the photo itself |
| `gallery/hedge-trimming/cedar-hedge-squared-sunrise-petawawa.webp` | File name says cedar, the hedge is leafy |
| `gallery/junk-removal/dump-trailer-empty-after-landfill-run.webp` | Trailer plate is already blurred in the file |
| `gallery/junk-removal/dump-trailer-loaded-renovation-debris.webp` | Trailer plate is already blurred in the file |
| `gallery/junk-removal/dump-trailer-tipping-load-landfill.webp` | Trailer plate area is already blurred in the file |
| `gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp` | Plate is already blurred in the file |
| `gallery/landscaping/backyard-cleared-rock-border-after.webp` | File name says after, the photo shows overgrowth |
| `gallery/landscaping/stone-estate-manicured-lawn-gardens.webp` | File name says estate and manicured, the photo shows a rough slope |
| `gallery/pressure-washing/pressure-job-05.jpg` | A dark reflection in the patio door shows no face |
| `gallery/snow-removal/snow-job-08.jpg` | The wall screen shows a map that cannot be read |
| `gallery/snow-removal/tractor-cleared-driveway-sun-route-marker.webp` | Same frame as the excluded bluebird-day photo, but the address lettering is not readable in this file |
| `gallery/snow-removal/tractor-driveway-dawn-parked-suv.webp` | SUV plate is already smudged out in the file |
| `gallery/snow-removal/tractor-snowblower-rear-street-dawn.webp` | SUV plate is already smudged out in the file |
| `gallery/snow-removal/tractor-snowblowing-dawn-residential.webp` | Same house as the excluded sunrise photo; the number is hidden from this angle |
| `gallery/window-cleaning/stone-residence-after.jpg` | Reflection shows the photographer as a silhouette only |
| `gallery/window-cleaning/timber-home-streakfree.jpg` | A supplier banner with a business phone number is readable; it is an advert, not a customer detail |


## Crew photos to confirm

Crew are staff, so these are shown. Each one includes a crew member who
looks young. They carry the tag `confirm-crew-consent`; if consent is not
on file, `hidePhotosTagged("confirm-crew-consent")` removes all of them in
one line.

- `careers/crew-gutter-scoop-roof.webp`
- `careers/crew-ladders-banner.webp`
- `careers/crew-truck-lineup.webp`
- `crew/crew-truck-sunrise.webp`
- `gallery/house-washing/half-cleaned-siding-soft-wash-progress.webp`
- `gallery/house-washing/soft-wash-brush-scrubbing-siding.webp`
- `gallery/house-washing/suds-soft-wash-siding-action.webp`
- `gallery/pressure-washing/pressure-job-01.jpg`
- `gallery/snow-removal/snow-job-07.jpg`
- `gallery/window-cleaning/interior-team-action.jpg`


## Duplicates

- `gallery/snow-removal/drone-tractor-snowblowing-driveway.webp` is the same picture as `gallery/snow-removal/aerial-tractor-wooded-driveway.webp`
- `gallery/snow-removal/snow-job-04.jpg` is the same picture as `gallery/snow-removal/aerial-tractor-wooded-driveway.webp`
- `gallery/snow-removal/snow-job-14.jpg` is the same picture as `gallery/snow-removal/tractor-operator-snowblower-sunny-driveway.webp`
- `gallery/window-cleaning/residential-dormer.jpg` is the same picture as `beforeafter/window-before.jpg`
- `gallery/window-cleaning/storefront-squeegee.jpg` is the same picture as `gallery/window-cleaning/storefront-squeegee-action.jpg`

The copy with the better file is the one in `PHOTOS`.

## True pairs

A pair is only a pair when both photos show the same spot. Four were found.

| Pair | Service | How it is shown | Why |
| --- | --- | --- | --- |
| `window-siding-wash` | House washing, windows | Wipe (water sweep, or squeegee under Windows) | `beforeafter/window-before.jpg` and `window-after.jpg`: one window and its siding, taken six minutes apart from almost the same spot. The before photo is wider, so it is cropped to line up; a few percent of drift remains. |
| `gutter-run-garden` | Gutters | Side by side | `gutter-job-11.jpg` and `gutter-job-12.jpg`: the same gutter run and yard, framed differently. |
| `gutter-run-deck` | Gutters | Side by side | `gutter-job-13.jpg` and `gutter-job-14.jpg`: the same gutter and deck, framed differently. |
| `skylight-clean` | Windows | Side by side | `skylight-debris-before.jpg` and `skylight-clean-after.jpg`: the same skylight, from opposite sides. |

Only a pair marked `close` may be wiped over itself. A loose pair wiped
over itself would look like a trick, so those are two photos next to each
other.

Services with no true pair today: snow removal, landscaping, lawn mowing,
hedge trimming, junk removal, pressure washing. For those the gallery says
so in plain words and shows single photos.

Looked like pairs, and are not:

- Snow: `snow-job-10.jpg` and `snow-job-11.jpg` are a real same-house pair
  (buried, then cleared), but both show the house number. With the
  customer's permission, or a re-shoot, this becomes the snow pair.
- Landscaping: the walkway before and after face opposite ways and show
  the house number; the pool before and after show different sides.
- Junk removal: the loaded and empty trailer are the trailer, not a
  customer's space.
- `window-cleaning/modern-dark-frame-01.jpg` and `-02.jpg`: both clean.

## The three reveals

| Reveal | Real pair | Where it runs |
| --- | --- | --- |
| Water sweep (house washing) | `window-siding-wash` | Our work, under All and House washing |
| Squeegee (windows) | `window-siding-wash` | Our work, under Windows |
| Snow clear (driveways) | none usable | Kit page only, on labelled placeholder panels |

## Decisions

1. **The manifest is the gate.** New screens take photos from
   `lib/photos/manifest.ts` and nowhere else. A test fails when a file on
   disk is in none of its lists, so a new photo cannot reach the site
   without someone looking at it.
2. **Alt text says what is in the photo.** Several file names promise
   something the photo does not show; the alt text follows the photo.
3. **The viewer is built on Radix Dialog**, the same part the kit's Sheet
   uses. The kit has no full-screen dialog and a bottom sheet is the wrong
   shape for a photo. Nothing in `components/photos` imports the kit, so
   it builds with or without the foundation; the gallery takes the kit's
   AnimatedList as a prop.
4. **A reveal plays for 0.9 seconds.** That is longer than the 280 ms the
   design rules allow for a panel. A wipe that fast cannot be read, and it
   is the content, not a control. It plays once on scroll, stops the
   moment it is touched, and does not play at all with reduced motion.
5. **Up and down reveals are dragged by the handle on touch screens.**
   Anywhere else on the photo a finger scrolls the page.
6. **The quote button on photos is the quiet style.** The header keeps the
   one yellow quote button. Team and fleet photos have no quote link: there
   is no service to quote.
7. **Quote click event.** The site had no event for quote clicks, only
   page views. `PhotoCta` sends a GA4 event `quote_click` with the service,
   where it was pressed and the photo id, and does nothing when Google
   Analytics is not loaded.
8. **Back closes the viewer in one step.** Opening adds one history entry,
   moving between photos rewrites it. A page opened on a photo link closes
   by removing the link, not by leaving the site.
9. **Large files.** The two photos of the wipe pair are 2.5 MB and 2.2 MB
   on disk. They are only ever served through the image optimiser at the
   size the screen needs, never as the raw file.

## The old slider

`components/ui/before-after-slider.tsx` is used by the home page and
`/services/house-washing`. Changes made, each one for a screen reader or
keyboard user, none of them visible:

1. **Screen reader value text.** The handle now says what the number means
   ("30 percent before, 70 percent after", or "Before photo only"), not
   just "30".
2. **Orientation.** `aria-orientation="horizontal"` is stated.
3. **More keys.** Up and Down arrows work like Right and Left, and Page Up
   and Page Down move in larger steps, as the slider pattern expects.
   Left, Right, Home and End are unchanged.
4. **Touch target.** The handle still draws at 44 px. An invisible margin
   makes the area that takes a touch 48 px.
5. **Scrolling past it on a phone.** Before, a finger scrolling the page
   that started on the photo made the divider jump to the finger. Now the
   divider only moves for a sideways drag or a tap; an up or down swipe
   scrolls the page and leaves it alone. Mouse behaviour is unchanged.

Proof that nothing visible moved: screenshots of all four sliders (three on
the home page, one on `/services/house-washing`) at 390 px and 1280 px,
before and after the change, compared pixel by pixel. Result: @@PIXELS@@

Not changed, and why: the labels sit on top of the photo and the house
washing slider shows placeholder panels. Both are what a visitor sees
today, so they are reported above, not altered here.

## Wiring

The new screens are private until the ui_v2 foundation is on `main`. That
foundation (the `/v2` preview route, its layout and the kit in
`components/ui2`) had not landed when this work was pushed. A page file at
`app/(v2)/v2/our-work` committed without it would have been a public
address with the old layout, so it is not in this branch. Everything it
needs is: the page is two small files.

When the foundation is on `main`, add these.

`app/(v2)/v2/our-work/page.tsx`

```tsx
import type { Metadata } from "next";
import { OUR_WORK_METADATA } from "@/lib/photos/our-work-meta";
import { OurWorkScreen } from "./OurWorkScreen";

// The same title, description and canonical as the old /our-work page.
// No `robots` here: the preview layout handles that.
export const metadata: Metadata = {
  title: OUR_WORK_METADATA.title,
  description: OUR_WORK_METADATA.description,
  alternates: { canonical: OUR_WORK_METADATA.alternates.canonical },
};

export default function OurWorkV2Page() {
  return <OurWorkScreen />;
}
```

`app/(v2)/v2/our-work/OurWorkScreen.tsx`

```tsx
"use client";

import { AnimatedList } from "@/components/ui2";
import { OurWorkGallery } from "@/components/photos";

export function OurWorkScreen() {
  return <OurWorkGallery List={AnimatedList} />;
}
```

`lib/ui-v2.ts`, inside `V2_TWINS` (stays `ready: false` until checked in
the preview):

```ts
  "/our-work": { to: "/v2/our-work", ready: false },
```

`app/(v2)/v2/kit/KitGallery.tsx`, a new piece before `<UndoToast />`:

```tsx
import { RevealKitDemo } from "@/components/photos";

      <Piece name="Photo reveals" note="A real before photo wiped to a real after photo. Shown here on placeholder panels.">
        <RevealKitDemo />
      </Piece>
```

Still to do once those are in: open `/our-work` with the preview switch on
at 320, 390, 430, 768 and 1280 px and repeat the browser checks. Until
then they were run on a throwaway page that renders the same
`OurWorkGallery` with a copy of the kit's AnimatedList.

The old `/our-work/<category>` pages have no twin yet. `OurWorkGallery`
takes `initialFilter` (a service slug) if they should open the new
gallery on one service.

## Adding a photo later

1. Look at it at full size. Plate, house number, child, customer's face,
   customer details: if any, it goes in `EXCLUDED` with the reason.
2. Otherwise add it to `PHOTOS` with what it really shows as the alt text.
   The width and height are checked against the file by `npm test`.
3. A before and after pair goes in `PAIRS` only when both photos show the
   same spot. Mark it `close` only when they are taken from the same place
   and line up.
