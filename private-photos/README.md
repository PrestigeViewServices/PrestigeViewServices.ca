# Private photos

These are real PVS job photos that must not be on the public website. They
were moved here from `public/` so that no web address serves them. Nothing
in this folder is published: the site only serves files under `public/`.

Each file sits at the same sub-path it had under `public/`. The one list of
them is `lib/photos-private.ts`. A test (`tests/photos-private.test.ts`)
fails if one of these files is put back under `public/`, or if a page,
component or content list names one.

The owner's rule: real PVS photos only. No plates, house numbers, children
or customer details without permission.

## Why each group is held back

| Group in the list | Why it is here |
| --- | --- |
| `houseNumber` | A house number, a number plaque or a street address shows on a house front. That points at one customer's home. A plaque counts even when it cannot be read at this size: a sharper screen may read it. Some of these also show a family name plaque or a person who is not crew, so removing the number alone is not enough. |
| `plate` | A plate can be read, or a plate on a vehicle that is not PVS's can be seen, even too small to read. An unreadable sliver of a plate on a PVS truck is fine and stays on the site. |
| `customerDetails` | A screen shows a route or customer stops on a street map (the cab tablet, the shop wall screen), or a lettered sign at a customer's front door can be seen. |
| `person` | Someone who is not PVS crew can be seen. |
| `placeholder` | Not photos at all. Two colour panels that were shown on the house washing page as if they were results. |
| `clientSign` | A business client's sign, or another business's name, can be read. Held until that business says yes in writing. |
| `ageToConfirm` | Age to be confirmed by the owner. A crew member in the photo looks young, and the owner's rule bars children without permission. Only the owner knows their ages. Once he confirms each person is an adult (or has permission), the whole group goes back in one edit: move the files back and delete the `ageToConfirm` list. |

This file does not repeat what the numbers, plates or addresses are, on
purpose. Open the photo to see it.

## How a photo comes back

1. Fix the reason it is here. Pick one:
   - Blur or crop the number, plate, screen, sign or person, and save the result
     over the file. Check the result at full size, not as a thumbnail.
   - Or get permission. For a home, from the customer. For a business
     sign, from the business. Keep the yes in writing (an email is fine).
2. Move the file back to the same sub-path under `public/`, with `git mv`.
3. Take its line out of `lib/photos-private.ts`.
4. Add it to the photo manifest of the site (`lib/photos/manifest.ts`, once
   the new photo pages are merged) with alt text that says what is in the
   photo. Until that file exists, add it to the page or list that should
   show it.
5. Run `npm test`. It passes only when the list, this folder and
   `public/` agree.

The two placeholder panels should not come back. Replace them with a real
before and after pair of the same spot.

## Adding a photo to this folder

If a photo on the site turns out to show a number, a plate, customer
details or a client's sign: take it off every page first, `git mv` it here
at the same sub-path, and add its path to `lib/photos-private.ts`.

## One thing this folder does not do

The photos are still in this repository and in its history. Anyone who can
read the repository can see them. Moving them here takes them off the
website, not out of the repository.
