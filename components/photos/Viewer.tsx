"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Image, { getImageProps } from "next/image";
import { useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  DOUBLE_TAP_SCALE,
  IDENTITY,
  clampTransform,
  distance,
  doubleTapTransform,
  fitContain,
  historyStep,
  isDoubleTap,
  midpoint,
  neighbourIndexes,
  parsePhotoHash,
  photoHash,
  pinchScale,
  stepIndex,
  swipeResult,
  zoomAt,
  type Point,
  type Size,
  type Tap,
  type Transform,
} from "@/lib/photos/gesture";
import { sizesForWidth } from "@/lib/photos/image";
import { PHOTO_SERVICES, type Photo } from "@/lib/photos/manifest";
import { PhotoCta } from "./PhotoCta";
import { BUTTON_QUIET, TEXT_BODY, TEXT_STRONG } from "./ui";

/** A zoomed photo asks for a file this many times wider, so it stays sharp. */
const ZOOMED_FILE_SCALE = 2;

// ---------------------------------------------------------------------------
// usePhotoViewer: which photo is open, kept in step with the address bar.
// ---------------------------------------------------------------------------

export type PhotoViewerState = {
  /** Index into `photos` of the open photo, or null when closed. */
  index: number | null;
  /** Open a photo, move to another one, or close (null). */
  setIndex: (index: number | null) => void;
  openPhoto: (photo: Photo) => void;
};

/**
 * Each photo has its own link ("#photo=<id>"). Opening adds one history
 * entry, moving between photos rewrites it, and Back closes the viewer in a
 * single step. A page opened straight on a photo link shows that photo.
 *
 * Keep `photos` stable between renders (useMemo): the hook re-reads the
 * address when the list changes.
 */
export function usePhotoViewer(photos: readonly Photo[], options: { deepLink?: boolean } = {}): PhotoViewerState {
  const deepLink = options.deepLink ?? true;
  const [index, setIndexState] = useState<number | null>(null);
  const indexRef = useRef<number | null>(null);
  const ownsEntry = useRef(false);

  const apply = useCallback((next: number | null) => {
    indexRef.current = next;
    setIndexState(next);
  }, []);

  useEffect(() => {
    if (!deepLink) return;
    const sync = () => {
      const id = parsePhotoHash(window.location.hash);
      const found = id ? photos.findIndex((p) => p.id === id) : -1;
      ownsEntry.current = found >= 0 && (window.history.state as { pvsPhoto?: boolean } | null)?.pvsPhoto === true;
      apply(found >= 0 ? found : null);
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, [photos, deepLink, apply]);

  const setIndex = useCallback(
    (next: number | null) => {
      const target = next !== null && next >= 0 && next < photos.length ? next : null;
      if (deepLink && typeof window !== "undefined") {
        const step = historyStep({
          wasOpen: indexRef.current !== null,
          isOpen: target !== null,
          ownsEntry: ownsEntry.current,
        });
        const base = window.location.pathname + window.location.search;
        if (step === "push" && target !== null) {
          window.history.pushState({ pvsPhoto: true }, "", base + photoHash(photos[target].id));
          ownsEntry.current = true;
        } else if (step === "replace") {
          if (target !== null) {
            window.history.replaceState({ pvsPhoto: ownsEntry.current }, "", base + photoHash(photos[target].id));
          } else {
            window.history.replaceState({ pvsPhoto: false }, "", base);
          }
        } else if (step === "back") {
          ownsEntry.current = false;
          window.history.back();
        }
      }
      apply(target);
    },
    [photos, deepLink, apply]
  );

  const openPhoto = useCallback(
    (photo: Photo) => {
      const i = photos.findIndex((p) => p.id === photo.id);
      if (i >= 0) setIndex(i);
    },
    [photos, setIndex]
  );

  return { index, setIndex, openPhoto };
}

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------

export type ViewerProps = {
  photos: readonly Photo[];
  /** The open photo, or null when closed. Usually from usePhotoViewer. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
  /**
   * The element that opened a photo, so focus goes back to it on close
   * (after moving through photos, the one last shown). Without it, focus
   * goes back to whatever had it before the viewer opened.
   */
  getTrigger?: (photo: Photo) => HTMLElement | null;
  /** Leave the "Get this done at my home" button out. */
  hideCta?: boolean;
};

/**
 * Full-screen photo viewer.
 *
 * Touch: swipe left and right to move, swipe down to close, pinch or double
 * tap to zoom, drag to look around a zoomed photo.
 * Keys: Left and Right move, Home and End jump, + and - zoom, 0 resets,
 * Esc closes. Focus stays inside while it is open and goes back to the
 * photo that opened it.
 */
export function Viewer({ photos, index, onIndexChange, getTrigger, hideCta }: ViewerProps) {
  const open = index !== null && index >= 0 && index < photos.length;
  const photo = open ? photos[index] : null;
  const lastShown = useRef<Photo | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  if (photo) lastShown.current = photo;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onIndexChange(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay data-ui="v2" className="fixed inset-0 z-[1000] bg-[var(--pvs-navy-950,#070B14)]" />
        <Dialog.Content
          data-ui="v2"
          data-photo-viewer=""
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            // Still the element that opened the viewer: focus has not moved yet.
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            // Back to the photo last shown; if it has no button on the page,
            // back to whatever opened the viewer.
            const shown = lastShown.current ? getTrigger?.(lastShown.current) : null;
            const target = shown ?? (opener.current?.isConnected ? opener.current : null);
            if (target) {
              event.preventDefault();
              target.focus();
            }
          }}
          className={cn(
            "fixed inset-0 z-[1001] flex flex-col outline-none",
            "bg-[var(--pvs-navy-950,#070B14)]",
            TEXT_BODY
          )}
        >
          {photo && index !== null ? (
            <ViewerBody photos={photos} index={index} photo={photo} onIndexChange={onIndexChange} hideCta={hideCta} />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Gesture =
  | { kind: "swipe" | "pan"; start: Point; from: Transform; moved: boolean; axis: "x" | "y" | null; last: Point; lastTime: number; vx: number; vy: number }
  | { kind: "pinch"; from: Transform; startDistance: number };

function ViewerBody({
  photos,
  index,
  photo,
  onIndexChange,
  hideCta,
}: {
  photos: readonly Photo[];
  index: number;
  photo: Photo;
  onIndexChange: (index: number | null) => void;
  hideCta?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [transform, setTransform] = useState<Transform>(IDENTITY);
  const [swipe, setSwipe] = useState<Point>({ x: 0, y: 0 });
  const [gesturing, setGesturing] = useState(false);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<Tap | null>(null);

  const count = photos.length;
  const fitted = fitContain(photo, viewport);
  const zoomed = transform.scale > 1.01;
  const serviceLabel = PHOTO_SERVICES.find((s) => s.slug === photo.service)?.label ?? "Crew and fleet";

  // Measure the stage, and again when the screen turns or resizes.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setViewport({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A new photo starts unzoomed.
  useEffect(() => {
    setTransform(IDENTITY);
    setSwipe({ x: 0, y: 0 });
    lastTap.current = null;
  }, [photo.id]);

  // Fetch the photos either side so the next swipe shows at once.
  useEffect(() => {
    for (const i of neighbourIndexes(index, count)) {
      const next = photos[i];
      const width = fitContain(next, viewport).width;
      if (width <= 0) continue;
      const { props } = getImageProps({ src: next.src, alt: "", width: next.width, height: next.height, sizes: sizesForWidth(width) });
      const img = new window.Image();
      if (props.sizes) img.sizes = props.sizes;
      if (props.srcSet) img.srcset = props.srcSet;
      img.src = props.src;
    }
  }, [index, count, photos, viewport]);

  const go = useCallback(
    (delta: number) => {
      const next = stepIndex(index, delta, count);
      if (next !== index) onIndexChange(next);
    },
    [index, count, onIndexChange]
  );

  const zoomTo = (scale: number, point: Point = { x: 0, y: 0 }) =>
    setTransform((t) => (scale <= 1 ? IDENTITY : zoomAt(t, point, scale, fitted, viewport)));

  // Keys work wherever focus is inside the viewer.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    switch (e.key) {
      case "ArrowLeft":
        go(-1);
        break;
      case "ArrowRight":
        go(1);
        break;
      case "Home":
        if (index !== 0) onIndexChange(0);
        break;
      case "End":
        if (index !== count - 1) onIndexChange(count - 1);
        break;
      case "+":
      case "=":
        zoomTo(transform.scale * 1.5);
        break;
      case "-":
        zoomTo(transform.scale / 1.5);
        break;
      case "0":
        setTransform(IDENTITY);
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  /** A pointer position measured from the middle of the stage. */
  const fromCentre = (e: { clientX: number; clientY: number }): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
  };

  const startSingle = (p: Point, time: number) => {
    gesture.current = {
      kind: transform.scale > 1.01 ? "pan" : "swipe",
      start: p,
      from: transform,
      moved: false,
      axis: null,
      last: p,
      lastTime: time,
      vx: 0,
      vy: 0,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = fromCentre(e);
    pointers.current.set(e.pointerId, p);
    setGesturing(true);
    if (pointers.current.size === 1) {
      startSingle(p, e.timeStamp);
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", from: transform, startDistance: distance(a, b) };
      setSwipe({ x: 0, y: 0 });
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = fromCentre(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const scale = pinchScale(g.from.scale, g.startDistance, distance(a, b));
      setTransform(zoomAt(g.from, midpoint(a, b), scale, fitted, viewport));
      return;
    }
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < 8) return;
    g.moved = true;
    const dt = e.timeStamp - g.lastTime;
    if (dt > 0) {
      g.vx = (p.x - g.last.x) / dt;
      g.vy = (p.y - g.last.y) / dt;
      g.last = p;
      g.lastTime = e.timeStamp;
    }
    if (g.kind === "pan") {
      setTransform(clampTransform({ scale: g.from.scale, x: g.from.x + dx, y: g.from.y + dy }, fitted, viewport));
      return;
    }
    if (g.axis === null) g.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    setSwipe(g.axis === "x" ? { x: dx, y: 0 } : { x: 0, y: Math.max(0, dy) });
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = fromCentre(e);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const cancelled = e.type === "pointercancel";

    if (g?.kind === "pinch") {
      // One finger left: carry on as a drag from where it is now.
      const [rest] = [...pointers.current.values()];
      if (transform.scale <= 1.01) setTransform(IDENTITY);
      if (rest) startSingle(rest, e.timeStamp);
      else gesture.current = null;
      if (pointers.current.size === 0) setGesturing(false);
      return;
    }

    gesture.current = null;
    setGesturing(false);
    if (!g || cancelled) {
      setSwipe({ x: 0, y: 0 });
      return;
    }

    if (!g.moved) {
      const tap: Tap = { time: e.timeStamp, x: p.x, y: p.y };
      if (isDoubleTap(lastTap.current, tap)) {
        lastTap.current = null;
        setTransform((t) => doubleTapTransform(t, p, fitted, viewport));
      } else {
        lastTap.current = tap;
      }
      return;
    }

    if (g.kind === "swipe") {
      const result = swipeResult({
        dx: p.x - g.start.x,
        dy: p.y - g.start.y,
        vx: g.vx,
        vy: g.vy,
        width: viewport.width,
        height: viewport.height,
      });
      setSwipe({ x: 0, y: 0 });
      if (result === "next") go(1);
      else if (result === "previous") go(-1);
      else if (result === "close") onIndexChange(null);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY === 0) return;
    zoomTo(transform.scale * Math.exp(-e.deltaY * 0.002), fromCentre(e));
  };

  const still = gesturing || reducedMotion !== false;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-2 py-2 sm:px-4">
        <Dialog.Title className={cn("min-w-0 truncate pl-2 text-base font-semibold", TEXT_STRONG)}>
          {serviceLabel}
          <span className="font-normal text-[color:var(--pvs-text-muted,#A9B6CB)]">
            {" "}
            photo {index + 1} of {count}
          </span>
        </Dialog.Title>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => (zoomed ? setTransform(IDENTITY) : zoomTo(DOUBLE_TAP_SCALE))}
            aria-label={zoomed ? "Zoom out" : "Zoom in"}
            className={cn(BUTTON_QUIET, "px-0")}
          >
            {zoomed ? <ZoomOut aria-hidden className="h-5 w-5" /> : <ZoomIn aria-hidden className="h-5 w-5" />}
          </button>
          <Dialog.Close aria-label="Close photo" className={cn(BUTTON_QUIET, "px-0")}>
            <X aria-hidden className="h-5 w-5" />
          </Dialog.Close>
        </div>
      </div>

      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onWheel={onWheel}
        data-photo-stage=""
        className={cn("relative min-h-0 flex-1 touch-none select-none overflow-hidden", zoomed ? "cursor-grab" : "cursor-zoom-in")}
      >
        <div
          className="absolute inset-0"
          style={{
            transform: `translate3d(${transform.x + swipe.x}px, ${transform.y + swipe.y}px, 0) scale(${transform.scale})`,
            transition: still ? "none" : "transform 200ms cubic-bezier(0.2, 0, 0, 1)",
          }}
        >
          {fitted.width > 0 ? (
            // Asked for at the width it is really shown at, once the stage is measured.
            <Image
              key={photo.id}
              src={photo.src}
              alt={photo.alt}
              fill
              priority
              sizes={sizesForWidth(fitted.width * (zoomed ? ZOOMED_FILE_SCALE : 1))}
              draggable={false}
              className="pointer-events-none object-contain"
            />
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 px-4 pb-4 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className={cn("min-w-0 text-sm sm:text-base", TEXT_BODY)}>
          {photo.alt}
        </p>
        <div className="flex shrink-0 items-center justify-between gap-2">
          {!hideCta && photo.service ? (
            <PhotoCta service={photo.service} id={photo.id} from="viewer" serviceLabel={serviceLabel} className="px-3 text-sm" />
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => go(-1)} aria-disabled={index === 0} aria-label="Previous photo" className={cn(BUTTON_QUIET, "px-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40")}>
              <ChevronLeft aria-hidden className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-disabled={index === count - 1} aria-label="Next photo" className={cn(BUTTON_QUIET, "px-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40")}>
              <ChevronRight aria-hidden className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
