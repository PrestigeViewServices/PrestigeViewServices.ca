import Image from "next/image";
import { getPhoto, type Photo } from "@/lib/photos/manifest";
import { cn } from "@/lib/utils";

/**
 * The photos the new pages use by name.
 *
 * Every one is a pick from the photo system's cleared list
 * (lib/photos/manifest.ts), which is where the file, the words for screen
 * readers and the size come from. A photo that is not on that list cannot be
 * shown: sitePhoto() throws, and tests/v2-site.test.ts fails first.
 * How a photo gets on the list: docs/decisions/site-photos.md.
 */
export const SITE_PHOTOS = {
  crew: "crew-group-tractors-shop",
  aerialDriveway: "aerial-tractor-wooded-driveway",
  nightPlume: "night-snow-plume-tractor",
  tractorLineup: "tractor-lineup-blue-sky",
  aerialStreet: "aerial-tractor-plowing-snowy-street",
  windowLadder: "ladder-second-storey-window-cleaning",
  lawnStripes: "fresh-mow-stripes-front-lawn",
  sidingAfter: "white-siding-clean-after-wash-pembroke",
  squeegee: "crew-window-squeegee",
  roofGutter: "crew-roof-gutter-work",
  junkTrailer: "dump-trailer-loaded-renovation-debris",
  hedgeCrew: "hedge-trimming-cleanup-crew-pembroke",
  poolYard: "pool-deck-after-fresh-grade",
  deckWashed: "pressure-job-07",
  fenceMower: "stand-on-mower-fence-line-stripes",
} as const satisfies Record<string, string>;

export type SitePhotoKey = keyof typeof SITE_PHOTOS;

export function sitePhoto(key: SitePhotoKey): Photo {
  const photo = getPhoto(SITE_PHOTOS[key]);
  if (!photo) throw new Error(`${SITE_PHOTOS[key]} is not on the cleared photo list`);
  return photo;
}

export type SitePhotoProps = {
  photo: SitePhotoKey;
  /** The box shape, e.g. "aspect-[4/3]". The photo is cropped to fill it, so the page never jumps as it loads. */
  shape: string;
  /** How wide the photo is shown, for the browser to pick the right file size. */
  sizes: string;
  /** Load at once. Only for a photo in the first screen. */
  eager?: boolean;
  /** Which part of the photo to keep when cropping, e.g. "object-[50%_30%]". */
  focus?: string;
  className?: string;
};

/** A real PVS photo in a fixed-shape rounded box. Lazy unless told otherwise. For photos that open, see PhotoSet. */
export function SitePhoto({ photo, shape, sizes, eager = false, focus, className }: SitePhotoProps) {
  const data = sitePhoto(photo);
  return (
    <div className={cn("relative overflow-hidden rounded-2xl bg-pvs-navy-800", shape, className)}>
      <Image
        src={data.src}
        alt={data.alt}
        fill
        sizes={sizes}
        loading={eager ? undefined : "lazy"}
        priority={eager}
        className={cn("object-cover", focus)}
      />
    </div>
  );
}
