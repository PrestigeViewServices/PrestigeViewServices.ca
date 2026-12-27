# components/photos

The photo system for the new design. Owned by the photos work.
Data and maths live in `lib/photos`; everything here is a client component.

Import from the folder: `import { PairView, Viewer } from "@/components/photos"`.

## The one rule

The owner's rule: "Real PVS photos only. No plates, house numbers, children
or customer details without permission."

- Only show photos that are in `PHOTOS` in `lib/photos/manifest.ts`. Never
  type an image path by hand: pick a photo with `getPhoto(id)`,
  `photosForService(slug)` or `teamPhotos()`.
- Only show a before and after that is in `PAIRS`. No other two photos are
  ever presented as a pair. Use `pairsForService(slug)`; an empty list means
  there is no real pair and you show none.
- A wipe (slider or reveal) is only for a pair with `registration: "close"`.
  `PairView` decides this for you.
- A new photo file fails `npm test` until someone has looked at it and
  added it to the manifest.
- Photos that may never be shown are in `lib/photos-private.ts`, and only
  there. Do not import that file from anything the site runs.

## What is here

| Export | What it is |
| --- | --- |
| `PairView` | Give it a pair from `PAIRS`. A close pair becomes a slider or reveal, a loose pair becomes two photos side by side. Start here. |
| `BeforeAfter` | Two photos of the same spot with a draggable edge. `variant`: `"slider"`, `"squeegee"` (windows), `"water"` (house washing), `"snow"` (driveways). |
| `PairSideBySide` | A true pair shot from two angles: two photos next to each other, each with its word. |
| `RevealFrame` | The moving part of `BeforeAfter`, taking any two layers. Used by the kit demo. |
| `Viewer`, `usePhotoViewer` | Full-screen photo viewer and its state (which photo is open, kept in the address bar). |
| `OurWorkGallery` | The whole "Our work" screen: filters, true pairs first, the grid, the viewer. |
| `PhotoTile` | One photo in a grid: a button that opens it, and its quote link. |
| `PhotoCta` | "Get this done at my home": a link to `/quote?service=<slug>`. |
| `RevealKitDemo` | The reveals on labelled placeholder colour panels, for `/v2/kit`. |
| `tileId` | The DOM id of a photo's open button, so the viewer can hand focus back. |

From `lib/photos/manifest`: `PHOTOS`, `PAIRS`, `PHOTO_SERVICES`,
`getPhoto`, `getPair`, `pairPhotos`, `pairsForService`,
`wipePairForService`, `photosForService`, `teamPhotos`, and the types `Photo`, `PhotoPair`, `PhotoService`.

## Examples

A service page that may or may not have a real pair:

```tsx
import { PairView } from "@/components/photos";
import { pairsForService } from "@/lib/photos/manifest";

const pairs = pairsForService("house-washing");
return pairs.length > 0 ? <PairView pair={pairs[0]} service="house-washing" priority /> : null;
```

A few photos that open in the viewer:

```tsx
"use client";
import { PhotoTile, Viewer, tileId, usePhotoViewer } from "@/components/photos";
import { photosForService } from "@/lib/photos/manifest";

const photos = photosForService("lawn-mowing").slice(0, 6); // keep this list stable (module scope or useMemo)

export function LawnStrip() {
  const viewer = usePhotoViewer(photos);
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((p) => (
          <li key={p.id}><PhotoTile photo={p} onOpen={viewer.openPhoto} /></li>
        ))}
      </ul>
      <Viewer
        photos={photos}
        index={viewer.index}
        onIndexChange={viewer.setIndex}
        getTrigger={(p) => document.getElementById(tileId(p.id))}
      />
    </>
  );
}
```

The gallery with the kit's list animation:

```tsx
"use client";
import { AnimatedList } from "@/components/ui2";
import { OurWorkGallery } from "@/components/photos";

export function OurWorkScreen() {
  return <OurWorkGallery List={AnimatedList} />;
}
```

## Things to know

- **Layout shift.** Every frame holds its shape from the first paint
  (`aspect-ratio` from the manifest's width and height). Pass `priority` to
  the first pair or photo on a page only; everything else loads lazily.
- **`sizes`.** `BeforeAfter`, `PairView`, `PairSideBySide` and `PhotoTile`
  take a `sizes` string. Set it to the width the frame really has on your
  page, or phones download desktop files.
- **Touch.** A sideways slider takes sideways drags and lets up and down
  scrolling pass. An up and down reveal (water, snow) is dragged by its
  handle only on a touch screen, so the page still scrolls over the photo.
- **Keys.** Slider handle: arrows step, Page Up and Page Down jump, Home
  and End go to the ends. Viewer: Left and Right move, Home and End jump,
  `+` `-` `0` zoom, Esc closes.
- **Reduced motion.** Reveals do not play; they show as a still slider at
  half way, still draggable. The viewer changes photos without sliding.
- **One viewer per page.** Each photo's link is `#photo=<id>`; two viewers
  with deep links on one page would both answer it. Pass
  `usePhotoViewer(photos, { deepLink: false })` to all but one.
- **Portals.** The viewer renders in a portal and carries `data-ui="v2"`
  itself, so the new design's styles reach it.
- **Colours.** Styled with the `--pvs-*` CSS variables, each with its hex
  value as a fallback.
- **Quote clicks.** `PhotoCta` sends a GA4 event named `quote_click`
  (`service`, `link_source`, `photo_id`) when Google Analytics is loaded.
  The site had no quote click event before; see
  `docs/decisions/site-photos.md`.
- **The old slider.** `components/ui/before-after-slider.tsx` is the old
  design's slider and stays as it is for the old pages. New screens use
  `BeforeAfter`.
