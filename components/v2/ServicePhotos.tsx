"use client";

import { useCallback, useMemo } from "react";
import { PairView, PhotoTile, Viewer, tileId, usePhotoViewer } from "@/components/photos";
import { pairPhotos, type Photo, type PhotoPair, type PhotoService } from "@/lib/photos/manifest";

const PAIR_SIZES = "(min-width: 1200px) 560px, (min-width: 1024px) 47vw, 92vw";
const TILE_SIZES = "(min-width: 1200px) 370px, (min-width: 640px) 31vw, 46vw";

/**
 * A service page's photos: true before and after pairs, then single photos,
 * opening in one viewer. The page puts one "Get this done at my home" button
 * under them all, so the photos do not repeat it.
 */
export function ServicePhotos({ pairs, photos, service, serviceLabel }: { pairs: readonly PhotoPair[]; photos: readonly Photo[]; service: PhotoService; serviceLabel: string }) {
  const all = useMemo(
    () => [
      ...pairs.flatMap((pair) => {
        const { before, after } = pairPhotos(pair);
        return [before, after];
      }),
      ...photos,
    ],
    [pairs, photos]
  );
  const viewer = usePhotoViewer(all);
  const getTrigger = useCallback((photo: Photo) => document.getElementById(tileId(photo.id)), []);

  return (
    <>
      {pairs.length ? (
        <div className="mb-10 grid grid-cols-1 gap-8 lg:grid-cols-2">
          {pairs.map((pair) => (
            <PairView key={pair.id} pair={pair} service={service} serviceLabel={serviceLabel} sizes={PAIR_SIZES} onOpenPhoto={viewer.openPhoto} hideCta />
          ))}
        </div>
      ) : null}
      <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
        {photos.map((photo) => (
          <li key={photo.id} className="min-w-0">
            <PhotoTile photo={photo} onOpen={viewer.openPhoto} sizes={TILE_SIZES} hideCta />
          </li>
        ))}
      </ul>
      <Viewer photos={all} index={viewer.index} onIndexChange={viewer.setIndex} getTrigger={getTrigger} />
    </>
  );
}
