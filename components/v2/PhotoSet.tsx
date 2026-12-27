"use client";

import { useCallback, useMemo } from "react";
import Image from "next/image";
import { Viewer, tileId, usePhotoViewer } from "@/components/photos";
import type { Photo } from "@/lib/photos/manifest";
import { cn } from "@/lib/utils";
import { sitePhoto, type SitePhotoKey } from "./photos";

export type PhotoSetItem = {
  photo: SitePhotoKey;
  /** The box shape, e.g. "aspect-square". */
  shape: string;
  sizes: string;
  focus?: string;
  className?: string;
};

/**
 * A group of photos that open in the shared full-screen viewer: tap one, then
 * swipe or use the arrow keys through the rest. Use one per page, because the
 * open photo is kept in the address (#photo=...).
 */
export function PhotoSet({ items, className }: { items: readonly PhotoSetItem[]; className?: string }) {
  const photos = useMemo(() => items.map((item) => sitePhoto(item.photo)), [items]);
  const viewer = usePhotoViewer(photos);
  const getTrigger = useCallback((photo: Photo) => document.getElementById(tileId(photo.id)), []);

  return (
    <div className={className}>
      {items.map((item, i) => {
        const photo = photos[i];
        return (
          <button
            key={photo.id}
            type="button"
            id={tileId(photo.id)}
            onClick={() => viewer.openPhoto(photo)}
            aria-label={`Open photo: ${photo.alt}`}
            className={cn("relative block w-full overflow-hidden rounded-2xl bg-pvs-navy-800", item.shape, item.className)}
          >
            <Image src={photo.src} alt={photo.alt} fill sizes={item.sizes} loading="lazy" className={cn("object-cover", item.focus)} />
          </button>
        );
      })}
      <Viewer photos={photos} index={viewer.index} onIndexChange={viewer.setIndex} getTrigger={getTrigger} />
    </div>
  );
}
