import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The one place the new pages get photos from.
 *
 * Every photo listed here was opened and looked at by hand (and crops of the
 * houses and trucks checked at full size) for a licence plate, a readable
 * house number, a child or a customer's details. The ones left out, and why,
 * are in docs/decisions/site.md.
 *
 * SWAP POINT: when the photo system (components/photos, lib/photos/manifest)
 * is merged, replace SITE_PHOTOS with picks from its cleared list (getPhoto)
 * and SitePhoto with its picture component. Nothing else on the pages reads
 * photo files directly.
 */
export type SitePhotoData = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

export const SITE_PHOTOS = {
  crew: {
    src: "/images/fleet/crew-group-tractors-shop.webp",
    alt: "The Prestige View Services crew in hi-vis jackets standing in front of their tractors and truck outside the shop",
    width: 2000,
    height: 1500,
  },
  aerialDriveway: {
    src: "/images/gallery/snow-removal/aerial-tractor-wooded-driveway.webp",
    alt: "A PVS tractor clearing a long driveway between snow-covered pines, seen from above",
    width: 1440,
    height: 981,
  },
  nightPlume: {
    src: "/images/gallery/snow-removal/night-snow-plume-tractor.webp",
    alt: "A PVS tractor throwing a plume of snow off a driveway at night, lights on",
    width: 1081,
    height: 1920,
  },
  tractorLineup: {
    src: "/images/fleet/tractor-lineup-blue-sky.webp",
    alt: "Four PVS tractors lined up outside the shop under a clear sky",
    width: 1500,
    height: 2000,
  },
  aerialStreet: {
    src: "/images/gallery/snow-removal/aerial-tractor-plowing-snowy-street.webp",
    alt: "A PVS tractor on a snowy street beside a wooded lot, seen from above",
    width: 900,
    height: 1600,
  },
  windowLadder: {
    src: "/images/gallery/window-cleaning/ladder-second-storey-window-cleaning.webp",
    alt: "A PVS crew member on a ladder cleaning a second-storey window",
    width: 1201,
    height: 1600,
  },
  lawnStripes: {
    src: "/images/gallery/lawn-mowing/fresh-mow-stripes-front-lawn.webp",
    alt: "A front lawn with fresh mowing stripes",
    width: 1201,
    height: 1600,
  },
  sidingAfter: {
    src: "/images/gallery/house-washing/white-siding-clean-after-wash-pembroke.webp",
    alt: "Clean white siding, soffit and downspout after a house wash",
    width: 1201,
    height: 1600,
  },
  squeegee: {
    src: "/images/careers/crew-window-squeegee.webp",
    alt: "A PVS crew member squeegeeing a window on a brick house",
    width: 1800,
    height: 1200,
  },
  roofGutter: {
    src: "/images/careers/crew-roof-gutter-work.webp",
    alt: "A PVS crew member clearing a gutter from a roof",
    width: 1800,
    height: 1046,
  },
  junkTrailer: {
    src: "/images/gallery/junk-removal/dump-trailer-loaded-renovation-debris.webp",
    alt: "A PVS dump trailer loaded with renovation debris at the landfill",
    width: 1500,
    height: 2000,
  },
  windowBefore: {
    src: "/images/beforeafter/window-before.jpg",
    alt: "A window and the siding around it, dull and streaked, before a wash",
    width: 4032,
    height: 3024,
  },
  windowAfter: {
    src: "/images/beforeafter/window-after.jpg",
    alt: "The same window and siding, clean, after a wash",
    width: 4032,
    height: 3024,
  },
} as const satisfies Record<string, SitePhotoData>;

export type SitePhotoKey = keyof typeof SITE_PHOTOS;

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

/** A real PVS photo in a fixed-shape rounded box. Lazy unless told otherwise. */
export function SitePhoto({ photo, shape, sizes, eager = false, focus, className }: SitePhotoProps) {
  const data = SITE_PHOTOS[photo];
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
