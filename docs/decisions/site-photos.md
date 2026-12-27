# Site photos: the decisions

The owner's rule, word for word:

> Real PVS photos only. No plates, house numbers, children or customer
> details without permission.

This repository is public. So this file says how many photos are held back
and for what kind of reason, and never what a photo that is held back
shows. Do not add that here, in a commit message, or in a comment.

## The lists

Every job, crew, fleet and careers photo is in exactly one list, and
`tests/photos-manifest.test.ts` fails when one is in none or in two.

| List | Where | Photos |
| --- | --- | --- |
| Shown by the new design (`PHOTOS`) | `lib/photos/manifest.ts` | 124 |
| May never be shown (`PRIVATE_PHOTOS`) | `lib/photos-private.ts` | 78 |
| On the current pages, not used by the new design (`NOT_USED`) | `lib/photos/manifest.ts` | 2 |
| The same picture as one already shown (`DUPLICATES`) | `lib/photos/manifest.ts` | 4 |

`lib/photos-private.ts` is the only list of photos that may not be shown.
The manifest does not repeat it and does not import it: the gallery runs
in the browser, and the list has no business in a script every visitor
downloads. Tests keep them apart.

Held back, by kind of reason:

| Reason | Photos |
| --- | --- |
| House number or address | 34 |
| Vehicle plate | 18 |
| A client's sign, until that business says yes | 10 |
| A crew member's age is for the owner to confirm | 9 |
| Customer details | 3 |
| A person who is not crew | 2 |
| Not a real photo | 2 |

The files are in `private-photos/`, which no web address serves. How one
comes back is in `private-photos/README.md`.

## How the photos were checked

Every file was opened and looked at, then the ones showing a house front or
a street were looked at again close to full size, then a second person
looked through the live ones. The stricter answer won each time. It is
still a judgement, not a proof: one more pass through `PHOTOS` at full
size before the new design is switched on is worth an hour.

What stops a private photo from showing:

- None of the files is under `public/`.
- No file in `app/`, `components/` or `lib/` names one
  (`tests/photos-private.test.ts`).
- The new design may only name photos that are in `PHOTOS`, and nothing in
  `PHOTOS`, in a pair or behind a duplicate is private
  (`tests/photos-manifest.test.ts`).

## True pairs

A pair is only a pair when both photos show the same spot. Four were found.

| Pair | Service | How it is shown |
| --- | --- | --- |
| `window-siding-wash` | House washing, windows | Wipe (water sweep, or squeegee under Windows) |
| `gutter-run-garden` | Gutters | Side by side |
| `gutter-run-deck` | Gutters | Side by side |
| `skylight-clean` | Windows | Side by side |

Only a pair marked `close` may be wiped over itself. A loose pair wiped
over itself would look like a trick, so those are two photos next to each
other.

Services with no true pair today: snow removal, landscaping, lawn mowing,
hedge trimming, junk removal, pressure washing. For those the gallery says
so in plain words and shows single photos. New photos taken from one spot,
before and after, with no number, plate or person in frame, would fix that.
Snow first.

## The three reveals

| Reveal | Real pair | Where it runs |
| --- | --- | --- |
| Water sweep (house washing) | `window-siding-wash` | Our work, under All and House washing |
| Squeegee (windows) | `window-siding-wash` | Our work, under Windows |
| Snow clear (driveways) | none yet | Kit page only, on labelled placeholder panels |

## Decisions

1. **The manifest is the gate.** New screens take photos from
   `lib/photos/manifest.ts` and nowhere else. A test fails when a file on
   disk is in no list, so a new photo cannot reach the site without someone
   looking at it.
2. **Alt text says what is in the photo.** Several file names promise
   something the photo does not show; the alt text follows the photo.
3. **The viewer is built on Radix Dialog**, the same part the kit's Sheet
   uses. The kit has no full-screen dialog and a bottom sheet is the wrong
   shape for a photo. `components/photos` does not import the kit; the
   page passes the kit's AnimatedList to the gallery as a prop.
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

Proof that nothing visible moved, and where the proof stops:

- The slider on `/services/house-washing` was photographed at 390 px and
  1280 px before and after the change. 0 pixels differ.
- The three home page sliders sit below content whose height is not the
  same on every load, so two screenshots of them never line up, changed
  or not. For those, the old and the changed component were put on one
  test page with the same photos. At 358 px wide all four pairs differ in
  under 1 percent of pixels, by at most 8 levels out of 255 (the browser
  resampling a photo at a different place). At 768 px two pairs match the
  same way and two (the tall 3:4 ones) differ in 3 percent of pixels along
  edges, which is what a one pixel offset between the two copies on the
  test page looks like. That was not run down, so for those two at that
  width the claim rests on the code: the only visual addition is an
  invisible, larger touch area around the handle.

Measured on a phone-sized touch screen, old then new: an up or down swipe
over the photo moved the divider by 30 points before, 0 after, and the
page scrolled 164 px both times. A sideways drag and a tap land in the
same place as before.

Not changed: the labels sit on top of the photo, as they do today.

## Wiring

- `app/(v2)/v2/our-work/page.tsx` and `OurWorkScreen.tsx`: the new "Our
  work" page. Same title, description and canonical as the current page.
- `lib/ui-v2.ts`: `"/our-work": { to: "/v2/our-work", ready: false }`. Only
  a preview device sees it.
- `app/(v2)/v2/kit/KitGallery.tsx` shows the three reveals on placeholder
  panels.
- The quote link on every photo goes to `/quote?service=<slug>`.

Not done: the current `/our-work/<category>` pages have no new version.
`OurWorkGallery` takes `initialFilter` (a service slug) if they should open
the new gallery on one service.

## Adding a photo later

1. Look at it at full size, not as a thumbnail.
2. A plate, a house number, a child, a customer's face, customer details or
   another business's sign: put the file in `private-photos/` and its path
   in `lib/photos-private.ts` under the kind of reason. Write nothing about
   what is in it.
3. Otherwise put it under `public/images/` and add it to `PHOTOS`, with
   what it really shows as the alt text. `npm test` checks the width and
   height against the file.
4. A before and after goes in `PAIRS` only when both photos show the same
   spot. Mark it `close` only when they are taken from the same place and
   line up.
