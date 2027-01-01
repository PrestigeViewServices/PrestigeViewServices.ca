"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { capDensity } from "@/lib/photos/image";
import {
  PAIRS,
  PHOTOS,
  PHOTO_SERVICES,
  pairPhotos,
  photosForService,
  teamPhotos,
  type Photo,
  type PhotoPair,
  type PhotoService,
} from "@/lib/photos/manifest";
import { PairView, tileId } from "./BeforeAfter";
import { PhotoCta } from "./PhotoCta";
import { Viewer, usePhotoViewer } from "./Viewer";
import { BUTTON_QUIET, FEEDBACK, FOCUS, SURFACE, TEXT_BODY, TEXT_MUTED, TEXT_STRONG } from "./ui";

/**
 * The shape of the kit's AnimatedList (components/ui2), so it can be passed
 * straight in: <OurWorkGallery List={AnimatedList} />. Without it the
 * gallery uses a plain list.
 */
export type GalleryListProps<T> = {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T, index: number) => ReactNode;
  as?: "ul" | "ol";
  className?: string;
  itemClassName?: string;
};
export type GalleryListComponent = <T>(props: GalleryListProps<T>) => ReactNode;

function PlainList<T>({ items, getKey, renderItem, as: Tag = "ul", className, itemClassName }: GalleryListProps<T>) {
  return (
    <Tag className={className}>
      {items.map((item, i) => (
        <li key={getKey(item)} className={itemClassName}>
          {renderItem(item, i)}
        </li>
      ))}
    </Tag>
  );
}

type Filter = "all" | "team" | PhotoService;
const PAGE = 24;
// What the grid really gives a tile: four across (267 px at full width),
// three across from 640 px, two across on a phone.
const TILE_SIZES = capDensity("(min-width: 1152px) 267px, (min-width: 1024px) 25vw, (min-width: 640px) 31vw, 44vw");
// A pair: half the 1152 px column on a desktop, the screen less its padding below that.
const PAIR_SIZES = capDensity("(min-width: 1152px) 536px, (min-width: 1024px) 47vw, 92vw");

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  ...PHOTO_SERVICES.map((s) => ({ id: s.slug as Filter, label: s.label })),
  { id: "team", label: "Crew and fleet" },
];

function serviceLabel(service: PhotoService | null): string {
  return PHOTO_SERVICES.find((s) => s.slug === service)?.label ?? "Crew and fleet";
}

export type OurWorkGalleryProps = {
  photos?: readonly Photo[];
  pairs?: readonly PhotoPair[];
  /** The kit's AnimatedList, for the filter animation. */
  List?: GalleryListComponent;
  initialFilter?: Filter;
  /** Heading level of the page title. Default h1. */
  headingLevel?: "h1" | "h2";
  className?: string;
};

/**
 * The whole "Our work" screen: filters by service, true before and after
 * pairs first, then every cleared photo, each opening in the viewer and
 * each with its "Get this done at my home" link.
 */
export function OurWorkGallery({
  photos = PHOTOS,
  pairs = PAIRS,
  List = PlainList,
  initialFilter = "all",
  headingLevel = "h1",
  className,
}: OurWorkGalleryProps) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [shown, setShown] = useState(PAGE);

  const shownPairs = useMemo(
    () => (filter === "all" ? [...pairs] : filter === "team" ? [] : pairs.filter((p) => p.services.includes(filter))),
    [pairs, filter]
  );

  // The grid leaves out the halves of the pairs shown above it.
  const grid = useMemo(() => {
    const inPairs = new Set(shownPairs.flatMap((p) => [p.beforeId, p.afterId]));
    const list =
      filter === "all"
        ? [...PHOTO_SERVICES.flatMap((s) => photosForService(s.slug, photos)), ...teamPhotos(photos)]
        : filter === "team"
          ? teamPhotos(photos)
          : photosForService(filter, photos);
    return list.filter((p) => !inPairs.has(p.id));
  }, [photos, shownPairs, filter]);

  // The viewer walks the pair photos first, then the grid, in screen order.
  const viewerPhotos = useMemo(() => {
    const fromPairs = shownPairs.flatMap((p) => {
      const { before, after } = pairPhotos(p);
      return [before, after];
    });
    return [...fromPairs, ...grid];
  }, [shownPairs, grid]);

  const viewer = usePhotoViewer(viewerPhotos);

  // If the viewer walked past the last tile on screen, show the tiles up to
  // there, so focus has a tile to come back to.
  const openGridIndex = viewer.index === null ? -1 : viewer.index - (viewerPhotos.length - grid.length);
  useEffect(() => {
    if (openGridIndex >= shown) setShown(Math.ceil((openGridIndex + 1) / PAGE) * PAGE);
  }, [openGridIndex, shown]);

  const visible = useMemo(() => grid.slice(0, shown), [grid, shown]);
  const getTrigger = useCallback((photo: Photo) => document.getElementById(tileId(photo.id)), []);

  const pick = (next: Filter) => {
    setFilter(next);
    setShown(PAGE);
  };

  const Heading = headingLevel;
  const activeLabel = FILTERS.find((f) => f.id === filter)?.label ?? "All";
  const activeService = filter !== "all" && filter !== "team" ? filter : null;
  const total = grid.length + shownPairs.length * 2;

  return (
    <section className={cn("mx-auto w-full max-w-6xl px-4 py-8 sm:px-6", TEXT_BODY, className)} data-our-work="">
      <Heading className={cn("text-3xl font-bold sm:text-4xl", TEXT_STRONG)}>Our work</Heading>
      <p className={cn("mt-2 max-w-2xl text-base", TEXT_BODY)}>
        Real photos from our own jobs in Petawawa, Pembroke, Deep River and Chalk River. Nothing here is stock.
      </p>

      <div role="group" aria-label="Show photos of" className="mt-6 flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const on = f.id === filter;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              onClick={() => pick(f.id)}
              className={cn(
                "inline-flex min-h-12 items-center rounded-full border px-4 text-base font-semibold",
                FEEDBACK,
                FOCUS,
                on
                  ? "border-[color:var(--pvs-sun,#FFC317)] bg-[var(--pvs-sun,#FFC317)] text-[color:var(--pvs-navy-950,#070B14)]"
                  : cn("border-[color:var(--pvs-navy-600,#33456B)] hover:bg-[var(--pvs-navy-800,#121B2F)]", TEXT_BODY)
              )}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p aria-live="polite" className={cn("text-base", TEXT_MUTED)}>
          <span className={cn("font-semibold", TEXT_STRONG)}>{activeLabel}</span>
          {`: ${total} ${total === 1 ? "photo" : "photos"}`}
        </p>
        {activeService ? (
          <PhotoCta service={activeService} id={`filter-${activeService}`} from="photo" serviceLabel={activeLabel} />
        ) : null}
      </div>

      {shownPairs.length > 0 ? (
        <div className="mt-6">
          <h2 className={cn("text-xl font-semibold", TEXT_STRONG)}>Before and after, same spot</h2>
          <div className="mt-4 grid grid-cols-1 gap-8 lg:grid-cols-2">
            {shownPairs.map((pair, i) => {
              const service = activeService && pair.services.includes(activeService) ? activeService : pair.services[0];
              return (
                <PairView
                  key={pair.id}
                  pair={pair}
                  service={service}
                  serviceLabel={serviceLabel(service)}
                  priority={i === 0}
                  sizes={PAIR_SIZES}
                  onOpenPhoto={viewer.openPhoto}
                />
              );
            })}
          </div>
        </div>
      ) : activeService ? (
        <p className={cn("mt-6 max-w-2xl rounded-2xl border border-[color:var(--pvs-navy-700,#1E2A44)] px-4 py-3 text-base", SURFACE, TEXT_MUTED)}>
          We do not have a true before and after pair of the same spot for this service yet, so we are not showing one.
          These are single photos from real jobs.
        </p>
      ) : null}

      {grid.length > 0 ? (
        <div className="mt-8">
          {shownPairs.length > 0 ? <h2 className={cn("text-xl font-semibold", TEXT_STRONG)}>More photos</h2> : null}
          <List
            items={visible}
            getKey={(p: Photo) => p.id}
            as="ul"
            className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-4"
            itemClassName="min-w-0"
            renderItem={(p: Photo) => <PhotoTile photo={p} onOpen={viewer.openPhoto} />}
          />
          {shown < grid.length ? (
            <div className="mt-6 flex justify-center">
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className={BUTTON_QUIET}>
                Show more photos
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Viewer photos={viewerPhotos} index={viewer.index} onIndexChange={viewer.setIndex} getTrigger={getTrigger} />
    </section>
  );
}

export type PhotoTileProps = {
  photo: Photo;
  onOpen?: (photo: Photo) => void;
  sizes?: string;
  priority?: boolean;
  /** Leave the "Get this done at my home" link out. Team photos never have one. */
  hideCta?: boolean;
  className?: string;
};

/** One photo: a button that opens it, and its quote link. */
export function PhotoTile({ photo, onOpen, sizes = TILE_SIZES, priority = false, hideCta, className }: PhotoTileProps) {
  const picture = (
    <span className={cn("relative block aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[color:var(--pvs-navy-700,#1E2A44)]", SURFACE)}>
      <Image src={photo.src} alt={photo.alt} fill sizes={sizes} priority={priority} className="object-cover" />
    </span>
  );
  return (
    <div className={cn("min-w-0", className)}>
      {onOpen ? (
        <button
          type="button"
          id={tileId(photo.id)}
          onClick={() => onOpen(photo)}
          aria-label={`Open photo: ${photo.alt}`}
          className={cn("block w-full rounded-2xl", FOCUS)}
        >
          {picture}
        </button>
      ) : (
        picture
      )}
      {!hideCta && photo.service ? (
        <PhotoCta service={photo.service} id={photo.id} from="photo" look="link" serviceLabel={serviceLabel(photo.service)} />
      ) : null}
    </div>
  );
}
