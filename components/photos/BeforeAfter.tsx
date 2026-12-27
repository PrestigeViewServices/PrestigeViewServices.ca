"use client";

import Image from "next/image";
import { animate, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronsLeftRight, ChevronsUpDown, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { dragIntent, fractionAlong, sliderKeyValue, sliderValueText } from "@/lib/photos/gesture";
import { capDensity, scaleSizes } from "@/lib/photos/image";
import {
  pairPhotos,
  type CropBox,
  type Photo,
  type PhotoPair,
  type PhotoService,
} from "@/lib/photos/manifest";
import {
  REVEAL_AXIS,
  revealClipPath,
  revealEdgePoints,
  revealHandle,
  revealProgressAt,
  revealProgressFromValue,
  revealValue,
  revealVariantForService,
  type RevealVariant,
} from "@/lib/photos/reveal";
import { PhotoCta } from "./PhotoCta";
import { BUTTON_QUIET, CHIP, FOCUS, SURFACE, TEXT_MUTED } from "./ui";

/** How long a reveal takes to play, in seconds. See docs/decisions/site-photos.md. */
const REVEAL_SECONDS = 0.9;
const EASE_IN_OUT = [0.4, 0, 0.2, 1] as const;
const DEFAULT_SIZES = capDensity("(min-width: 1024px) 60vw, 100vw");
/**
 * A cropped before photo is laid out larger than its frame, so it needs a
 * larger file. Held a little under the true scale so a phone stays on the
 * 1200 px file and does not jump to the 1920 px one.
 */
const MAX_CROP_SCALE = 1.45;

/** Where each photo sits on screen, per variant: [first chip, second chip]. */
const LEGEND: Record<RevealVariant, readonly ["Before" | "After", "Before" | "After"]> = {
  slider: ["Before", "After"],
  squeegee: ["After", "Before"],
  water: ["After", "Before"],
  snow: ["Before", "After"],
};

// ---------------------------------------------------------------------------
// RevealFrame: the moving part. It does not care what the two layers are.
// ---------------------------------------------------------------------------

export type RevealFrameProps = {
  variant?: RevealVariant;
  /** Width divided by height. The frame holds this shape from the first paint. */
  aspectRatio: number;
  before: ReactNode;
  after: ReactNode;
  /** What a screen reader calls the slider, e.g. "Before and after: siding wash". */
  label: string;
  /**
   * Play the wipe once when the frame scrolls into view. Default: on for
   * the three reveals, off for the plain slider. Never plays for people who
   * asked for reduced motion: they get a still slider at the half way mark.
   */
  autoPlay?: boolean;
  className?: string;
};

export function RevealFrame({ variant = "slider", aspectRatio, before, after, label, autoPlay, className }: RevealFrameProps) {
  const plays = autoPlay ?? variant !== "slider";
  const axis = REVEAL_AXIS[variant];
  const reducedMotion = useReducedMotion();
  const frameRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(plays ? 0 : 0.5);
  const animation = useRef<{ stop: () => void } | null>(null);
  const touched = useRef(false);
  const drag = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);

  const stop = useCallback(() => {
    animation.current?.stop();
    animation.current = null;
  }, []);

  const play = useCallback(() => {
    stop();
    setProgress(0);
    animation.current = animate(0, 1, {
      duration: REVEAL_SECONDS,
      ease: [...EASE_IN_OUT],
      onUpdate: (v) => setProgress(v),
    });
  }, [stop]);

  // Reduced motion: no wipe. Show both photos, half each, still draggable.
  useEffect(() => {
    if (plays && reducedMotion) {
      stop();
      setProgress(0.5);
    }
  }, [plays, reducedMotion, stop]);

  // The Replay button is only for people who see the wipe. Decided after the
  // first paint, so the server and the browser render the same thing.
  const [canReplay, setCanReplay] = useState(false);
  useEffect(() => setCanReplay(plays && reducedMotion === false), [plays, reducedMotion]);

  // Fetch both photos as the frame comes near the screen. A browser never
  // loads a lazy photo that is clipped away completely, and before a reveal
  // plays the after photo is: left alone it would never arrive, and the
  // reveal, which waits for it, would never play.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const fetchNow = () => {
      for (const img of el.querySelectorAll("img")) img.loading = "eager";
    };
    if (typeof IntersectionObserver === "undefined") return fetchNow();
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        near.disconnect();
        fetchNow();
      },
      { rootMargin: "600px 0px" }
    );
    near.observe(el);
    return () => near.disconnect();
  }, []);

  // Play once, the first time most of the frame is on screen and its photos
  // have arrived (a wipe between two empty boxes shows nothing).
  useEffect(() => {
    const el = frameRef.current;
    if (!plays || reducedMotion !== false || !el || typeof IntersectionObserver === "undefined") return;
    let cancelled = false;
    const start = () => {
      if (!cancelled && !touched.current) play();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        const waiting = [...el.querySelectorAll("img")].filter((img) => !img.complete);
        if (waiting.length === 0) return start();
        let left = waiting.length;
        const done = () => {
          left -= 1;
          if (left === 0) start();
        };
        for (const img of waiting) {
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        }
      },
      { threshold: 0.6 }
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [plays, reducedMotion, play]);

  useEffect(() => stop, [stop]);

  const setFromPoint = (clientX: number, clientY: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const fx = fractionAlong(clientX, rect.left, rect.width);
    const fy = fractionAlong(clientY, rect.top, rect.height);
    setProgress(revealProgressAt(variant, fx, fy));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const onHandle = handleRef.current?.contains(e.target as Node) ?? false;
    const touch = e.pointerType === "touch";
    // An up and down reveal is only dragged by its handle on a touch screen:
    // anywhere else on the photo, a finger moving up or down scrolls the page.
    if (touch && axis === "y" && !onHandle) return;
    touched.current = true;
    stop();
    // A finger on the photo has to show which way it is going before the
    // slider moves, so the start of a page scroll never nudges it.
    const active = !touch || onHandle;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (active) setFromPoint(e.clientX, e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      const intent = dragIntent(e.clientX - d.x, e.clientY - d.y, axis);
      if (intent === null) return;
      if (intent === "across") {
        endDrag(e);
        return;
      }
      d.active = true;
    }
    setFromPoint(e.clientX, e.clientY);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    // A tap on the photo moves the edge to that spot.
    if (d && d.id === e.pointerId && !d.active) setFromPoint(e.clientX, e.clientY);
    endDrag(e);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const next = sliderKeyValue(e.key, revealValue(variant, progress));
    if (next === null) return;
    e.preventDefault();
    touched.current = true;
    stop();
    setProgress(revealProgressFromValue(variant, next));
  };

  const handle = revealHandle(variant, progress);
  const edge = revealEdgePoints(variant, progress);
  const [first, second] = LEGEND[variant];
  const FirstArrow = axis === "x" ? ArrowLeft : ArrowUp;
  const SecondArrow = axis === "x" ? ArrowRight : ArrowDown;
  const HandleIcon = axis === "x" ? ChevronsLeftRight : ChevronsUpDown;

  return (
    <div className={cn("w-full", className)} data-reveal={variant}>
      <div
        ref={frameRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
        style={{ aspectRatio: String(aspectRatio) }}
        className={cn(
          "relative w-full select-none overflow-hidden rounded-2xl border border-[color:var(--pvs-navy-700,#1E2A44)]",
          SURFACE,
          // Sideways reveals: the browser keeps up and down scrolling, we get the sideways drag.
          axis === "x" ? "touch-pan-y" : ""
        )}
      >
        <div className="pointer-events-none absolute inset-0">{before}</div>
        <div className="pointer-events-none absolute inset-0" style={{ clipPath: revealClipPath(variant, progress) }}>
          {after}
        </div>

        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polyline points={edge} fill="none" stroke="rgba(7,11,20,0.55)" strokeWidth={5} vectorEffect="non-scaling-stroke" />
          <polyline points={edge} fill="none" stroke="#FFFFFF" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>

        <div
          ref={handleRef}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation={axis === "x" ? "horizontal" : "vertical"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(revealValue(variant, progress) * 100)}
          aria-valuetext={sliderValueText(progress)}
          onKeyDown={onKeyDown}
          style={{
            // Kept inside the frame so it can always be reached.
            left: `clamp(24px, ${handle.left}%, calc(100% - 24px))`,
            top: `clamp(24px, ${handle.top}%, calc(100% - 24px))`,
          }}
          className={cn(
            "absolute grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center rounded-full border-2 active:cursor-grabbing",
            "border-[color:var(--pvs-navy-950,#070B14)] bg-[var(--pvs-sun,#FFC317)] text-[color:var(--pvs-navy-950,#070B14)]",
            axis === "x" ? "touch-pan-y" : "touch-none",
            FOCUS
          )}
        >
          <HandleIcon aria-hidden className="h-5 w-5" />
        </div>
      </div>

      <div className="mt-2 flex min-h-12 items-center justify-between gap-2">
        <span className={CHIP}>
          <FirstArrow aria-hidden className="h-4 w-4" />
          {first}
        </span>
        {canReplay ? (
          <button type="button" onClick={play} className={cn(BUTTON_QUIET, "px-3 text-sm")}>
            <RotateCcw aria-hidden className="h-4 w-4" />
            Replay
          </button>
        ) : null}
        <span className={CHIP}>
          {second}
          <SecondArrow aria-hidden className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BeforeAfter: RevealFrame with two real photos of the same spot.
// ---------------------------------------------------------------------------

type PhotoLike = Pick<Photo, "src" | "alt" | "width" | "height">;

export type BeforeAfterProps = {
  before: PhotoLike;
  after: PhotoLike;
  /** The part of the before photo that matches the whole after photo. */
  beforeCrop?: CropBox;
  variant?: RevealVariant;
  caption?: string;
  /** Screen reader name for the slider. Default: "Before and after". */
  label?: string;
  /** The `sizes` hint for the frame's width. */
  sizes?: string;
  /** Load both photos early. Set it on the first pair of a page only. */
  priority?: boolean;
  autoPlay?: boolean;
  /** Adds the "Get this done at my home" button for this service. */
  cta?: { service: PhotoService; id: string; serviceLabel?: string };
  className?: string;
};

export function BeforeAfter({
  before,
  after,
  beforeCrop,
  variant = "slider",
  caption,
  label = "Before and after",
  sizes = DEFAULT_SIZES,
  priority = false,
  autoPlay,
  cta,
  className,
}: BeforeAfterProps) {
  const crop = beforeCrop;
  return (
    <figure className={cn("w-full", className)}>
      <RevealFrame
        variant={variant}
        aspectRatio={after.width / after.height}
        label={label}
        autoPlay={autoPlay}
        before={
          crop ? (
            <div
              className="absolute"
              style={{
                width: `${100 / crop.w}%`,
                height: `${100 / crop.h}%`,
                left: `${(-crop.x / crop.w) * 100}%`,
                top: `${(-crop.y / crop.h) * 100}%`,
              }}
            >
              <Image
                src={before.src}
                alt={before.alt}
                fill
                sizes={scaleSizes(sizes, Math.min(1 / crop.w, MAX_CROP_SCALE))}
                priority={priority}
                draggable={false}
                className="object-cover"
              />
            </div>
          ) : (
            <Image src={before.src} alt={before.alt} fill sizes={sizes} priority={priority} draggable={false} className="object-cover" />
          )
        }
        after={<Image src={after.src} alt={after.alt} fill sizes={sizes} priority={priority} draggable={false} className="object-cover" />}
      />
      {caption ? (
        <figcaption className={cn("mt-1 text-sm", TEXT_MUTED)}>
          {caption}
        </figcaption>
      ) : null}
      {cta ? <PhotoCta service={cta.service} id={cta.id} from={variant === "slider" ? "pair" : "reveal"} serviceLabel={cta.serviceLabel} className="mt-3" /> : null}
    </figure>
  );
}

// ---------------------------------------------------------------------------
// PairSideBySide: a true pair shot from two angles. No wipe: that would look
// like a trick. Two photos next to each other, each with its word.
// ---------------------------------------------------------------------------

/** Each half is about half the frame: half the screen on a phone. */
const HALF_SIZES = capDensity("(min-width: 1024px) 30vw, 46vw");

export type PairSideBySideProps = {
  before: Photo;
  after: Photo;
  caption?: string;
  sizes?: string;
  priority?: boolean;
  /** Makes each photo a button, e.g. to open the viewer. */
  onOpenPhoto?: (photo: Photo) => void;
  cta?: { service: PhotoService; id: string; serviceLabel?: string };
  className?: string;
};

export function PairSideBySide({
  before,
  after,
  caption,
  sizes = HALF_SIZES,
  priority = false,
  onOpenPhoto,
  cta,
  className,
}: PairSideBySideProps) {
  const half = (photo: Photo, word: "Before" | "After") => {
    const picture = (
      <span className={cn("relative block aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[color:var(--pvs-navy-700,#1E2A44)]", SURFACE)}>
        <Image src={photo.src} alt={photo.alt} fill sizes={sizes} priority={priority} className="object-cover" />
      </span>
    );
    return (
      <div className="min-w-0">
        {onOpenPhoto ? (
          <button
            type="button"
            id={tileId(photo.id)}
            onClick={() => onOpenPhoto(photo)}
            aria-label={`Open photo. ${word}: ${photo.alt}`}
            className={cn("block w-full rounded-2xl", FOCUS)}
          >
            {picture}
          </button>
        ) : (
          picture
        )}
        <span className={cn(CHIP, "mt-2")}>{word}</span>
      </div>
    );
  };
  return (
    <figure className={cn("w-full", className)}>
      <div className="grid grid-cols-2 gap-3">
        {half(before, "Before")}
        {half(after, "After")}
      </div>
      {caption ? <figcaption className={cn("mt-2 text-sm", TEXT_MUTED)}>{caption}</figcaption> : null}
      {cta ? <PhotoCta service={cta.service} id={cta.id} from="pair" serviceLabel={cta.serviceLabel} className="mt-3" /> : null}
    </figure>
  );
}

/** The DOM id of the button that opens a photo, so focus can go back to it. */
export function tileId(photoId: string): string {
  return `photo-tile-${photoId}`;
}

// ---------------------------------------------------------------------------
// PairView: give it a pair from the manifest and it shows it the honest way.
// ---------------------------------------------------------------------------

export type PairViewProps = {
  pair: PhotoPair;
  /** Which of the pair's services this is shown for. Default: its main one. */
  service?: PhotoService;
  serviceLabel?: string;
  priority?: boolean;
  /** The width of the whole pair on your page. A side by side pair halves it itself. */
  sizes?: string;
  onOpenPhoto?: (photo: Photo) => void;
  /** Leave the "Get this done at my home" button out. */
  hideCta?: boolean;
  className?: string;
};

export function PairView({ pair, service, serviceLabel, priority, sizes, onOpenPhoto, hideCta, className }: PairViewProps) {
  const { before, after } = pairPhotos(pair);
  const shownFor = service && pair.services.includes(service) ? service : pair.services[0];
  const cta = hideCta ? undefined : { service: shownFor, id: pair.id, serviceLabel };
  if (pair.registration === "close") {
    return (
      <BeforeAfter
        before={before}
        after={after}
        beforeCrop={pair.beforeCrop}
        variant={revealVariantForService(shownFor)}
        caption={pair.caption}
        label={`Before and after. ${pair.caption}`}
        priority={priority}
        sizes={sizes}
        cta={cta}
        className={className}
      />
    );
  }
  return (
    <PairSideBySide
      before={before}
      after={after}
      caption={pair.caption}
      priority={priority}
      sizes={sizes ? scaleSizes(sizes, 0.5) : undefined}
      onOpenPhoto={onOpenPhoto}
      cta={cta}
      className={className}
    />
  );
}
