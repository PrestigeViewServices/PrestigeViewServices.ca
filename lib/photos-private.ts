/**
 * Photos that must never be shown on the site or served from public/.
 *
 * The files live in /private-photos (same sub-path as they had under
 * public/), which is not served. tests/photos-private.test.ts fails when
 * one of these names is referenced in app/, components/ or lib/, or when
 * one of these files exists under public/.
 *
 * How a photo comes back: private-photos/README.md.
 */
export type PrivatePhotoReason =
  | "houseNumber"
  | "plate"
  | "customerDetails"
  | "person"
  | "placeholder"
  | "clientSign"
  | "ageToConfirm";

export const PRIVATE_PHOTO_REASONS: Record<PrivatePhotoReason, string> = {
  houseNumber: "A house number, a number plaque or a street address shows on a house front, readable or not.",
  plate: "A plate can be read, or a plate on a vehicle that is not PVS's can be seen.",
  customerDetails: "A screen shows a route or customer stops on a street map, or a lettered sign at a customer's door can be seen.",
  person: "Someone who is not PVS crew can be seen.",
  placeholder: "Not a photo: a colour panel that was shown as a result.",
  clientSign: "A client's sign or another business's name can be read. Held until that business says yes.",
  ageToConfirm: "Age to be confirmed by the owner: a crew member looks young. Comes back once the owner confirms they are an adult, or has permission.",
};

/** Paths as they were under public/. Keep each list sorted. */
export const PRIVATE_PHOTOS: Record<PrivatePhotoReason, readonly string[]> = {
  houseNumber: [
    "/images/gallery/gutter-cleaning/crew-ladder-gutters.jpg",
    "/images/gallery/gutter-cleaning/gutter-flush-stone-two-storey-home.webp",
    "/images/gallery/landscaping/beige-two-storey-manicured-property.webp",
    "/images/gallery/landscaping/interlock-walkway-after-charcoal-border.webp",
    "/images/gallery/landscaping/interlock-walkway-after-wide.webp",
    "/images/gallery/landscaping/interlock-walkway-before-old-pavers.webp",
    "/images/gallery/landscaping/interlock-walkway-compacting-crew.webp",
    "/images/gallery/landscaping/interlock-walkway-excavation-sand-base.webp",
    "/images/gallery/landscaping/interlock-walkway-polymeric-sand-finish.webp",
    "/images/gallery/lawn-mowing/fresh-cut-front-lawn-brick-home.webp",
    "/images/gallery/lawn-mowing/lawn-job-06.jpg",
    "/images/gallery/lawn-mowing/lawn-job-08.jpg",
    "/images/gallery/lawn-mowing/mow-stripes-backyard-brick-home.webp",
    "/images/gallery/pressure-washing/pressure-job-02.jpg",
    "/images/gallery/pressure-washing/pressure-job-03.jpg",
    "/images/gallery/pressure-washing/pressure-job-08.jpg",
    "/images/gallery/snow-removal/box-plow-townhouse-driveway.webp",
    "/images/gallery/snow-removal/cleared-driveway-sunny-new-build.webp",
    "/images/gallery/snow-removal/snow-job-06.jpg",
    "/images/gallery/snow-removal/snow-job-10.jpg",
    "/images/gallery/snow-removal/snow-job-11.jpg",
    "/images/gallery/snow-removal/snow-job-13.jpg",
    "/images/gallery/snow-removal/snow-job-14.jpg",
    "/images/gallery/snow-removal/snowy-ranch-home-blue-sky.webp",
    "/images/gallery/snow-removal/tractor-cleared-driveway-bluebird-day.webp",
    "/images/gallery/snow-removal/tractor-cleared-estate-driveway-winter.webp",
    "/images/gallery/snow-removal/tractor-operator-snowblower-sunny-driveway.webp",
    "/images/gallery/snow-removal/tractor-snowblower-rear-street-dawn.webp",
    "/images/gallery/snow-removal/tractor-snowblowing-sunrise-residential.webp",
    "/images/gallery/snow-removal/tractor-sunny-cleared-driveway.webp",
    "/images/gallery/window-cleaning/cape-cod-home.jpg",
    "/images/gallery/window-cleaning/heritage-home-bay-window-clean.webp",
    "/images/gallery/window-cleaning/residential-home-exterior.jpg",
    "/images/gallery/window-cleaning/two-storey-porch-home-clean-windows.webp",
  ],
  plate: [
    "/images/crew/crew-support-truck.webp",
    "/images/gallery/gutter-cleaning/gutter-job-09.jpg",
    "/images/gallery/gutter-cleaning/harnessed-tech-flushing-roof-gutters.webp",
    "/images/gallery/junk-removal/junk-job-03.jpg",
    "/images/gallery/junk-removal/junk-job-05.jpg",
    "/images/gallery/landscaping/interlock-walkway-laying-pavers.webp",
    "/images/gallery/landscaping/interlock-walkway-plate-compactor-base.webp",
    "/images/gallery/lawn-mowing/aerial-drone-property.jpg",
    "/images/gallery/lawn-mowing/lawn-job-02.jpg",
    "/images/gallery/snow-removal/aerial-tractor-leaving-cleared-driveway.webp",
    "/images/gallery/snow-removal/aerial-two-tractors-apartment-lot-night.webp",
    "/images/gallery/snow-removal/crew-shovelling-walkway-front-door.webp",
    "/images/gallery/snow-removal/pvs-truck-commercial-lot-night.webp",
    "/images/gallery/snow-removal/snow-job-03.jpg",
    "/images/gallery/snow-removal/snow-job-09.jpg",
    "/images/gallery/snow-removal/snow-job-12.jpg",
    "/images/gallery/snow-removal/tractor-blade-clearing-driveway-blue-sky.webp",
    "/images/gallery/snow-removal/tractor-night-holiday-lights-house.webp",
  ],
  customerDetails: [
    "/images/gallery/snow-removal/cleared-driveway-night-scraped-clean.webp",
    "/images/gallery/snow-removal/snow-job-08.jpg",
    "/images/gallery/snow-removal/tractor-cab-route-tablet.webp",
  ],
  person: [
    "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp",
    "/images/gallery/pressure-washing/pressure-job-05.jpg",
  ],
  placeholder: [
    "/images/beforeafter/house-after.jpg",
    "/images/beforeafter/house-before.jpg",
  ],
  clientSign: [
    "/images/gallery/junk-removal/junk-job-01.jpg",
    "/images/gallery/junk-removal/junk-job-02.jpg",
    "/images/gallery/window-cleaning/aw-drive-thru.jpg",
    "/images/gallery/window-cleaning/aw-exterior-rain.jpg",
    "/images/gallery/window-cleaning/downtown-storefront-sip-social.webp",
    "/images/gallery/window-cleaning/neighbours-storefront.jpg",
    "/images/gallery/window-cleaning/pembroke-victorian-home.jpg",
    "/images/gallery/window-cleaning/petro-canada-storefront.jpg",
    "/images/gallery/window-cleaning/star-set-jewellers.jpg",
    "/images/gallery/window-cleaning/timber-home-streakfree.jpg",
  ],
  ageToConfirm: [
    "/images/careers/crew-gutter-scoop-roof.webp",
    "/images/careers/crew-ladders-banner.webp",
    "/images/careers/crew-truck-lineup.webp",
    "/images/crew/crew-truck-sunrise.webp",
    "/images/gallery/house-washing/half-cleaned-siding-soft-wash-progress.webp",
    "/images/gallery/house-washing/soft-wash-brush-scrubbing-siding.webp",
    "/images/gallery/house-washing/suds-soft-wash-siding-action.webp",
    "/images/gallery/pressure-washing/pressure-job-01.jpg",
    "/images/gallery/snow-removal/snow-job-07.jpg",
  ],
};

/** Every blocked path, in one flat list. */
export const PRIVATE_PHOTO_PATHS: readonly string[] =
  Object.values(PRIVATE_PHOTOS).flat();
