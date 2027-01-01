"use client";

import Image from "next/image";
import { ChevronsLeftRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { dragIntent } from "@/lib/photos/gesture";

type BeforeAfterSliderProps = {
  beforeSrc: string;
  afterSrc: string;
  beforeAlt: string;
  afterAlt: string;
  /**
   * Part of the before photo to show, as fractions of that photo. For a
   * before shot framed wider than the after, so the two line up.
   */
  beforeCrop?: { x: number; y: number; w: number; h: number };
  /** Initial divider position as a percentage (0-100). Defaults to 50. */
  initialPosition?: number;
  beforeLabel?: string;
  afterLabel?: string;
  /** Tailwind aspect-ratio class for the frame. Defaults to landscape 3:2. */
  aspectClass?: string;
  className?: string;
};

/**
 * Draggable before/after image comparison.
 *
 * - Pointer-based drag (mouse + touch via Pointer Events).
 * - Keyboard accessible: focus the handle and use the arrow keys to nudge,
 *   Page Up/Down to jump, Home/End to snap.
 * - On a touch screen a finger moving up or down over the photo scrolls the
 *   page and leaves the divider alone; a sideways drag or a tap moves it.
 * - Both images are rendered with next/image; the "before" layer is clipped
 *   via clip-path so no extra paint cost from cropping.
 */
export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeAlt,
  afterAlt,
  beforeCrop,
  initialPosition = 50,
  beforeLabel = "Before",
  afterLabel = "After",
  aspectClass = "aspect-[3/2]",
  className,
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  // A finger that has touched the photo but not yet shown which way it is going.
  const pendingRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const [position, setPosition] = useState(initialPosition);

  const setFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(0, Math.min(100, pct)));
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (pending && e.pointerId === pending.id) {
        const intent = dragIntent(e.clientX - pending.x, e.clientY - pending.y, "x");
        if (intent === null) return;
        pendingRef.current = null;
        // Up or down: the page is scrolling. Leave the divider where it is.
        if (intent === "across") return;
        draggingRef.current = true;
      }
      if (!draggingRef.current) return;
      setFromClientX(e.clientX);
    };
    const onUp = (e: PointerEvent) => {
      // A tap that never moved: jump to it, as a mouse click does.
      const pending = pendingRef.current;
      if (pending && e.pointerId === pending.id) setFromClientX(e.clientX);
      pendingRef.current = null;
      draggingRef.current = false;
    };
    const onCancel = () => {
      pendingRef.current = null;
      draggingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [setFromClientX]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      // Wait to see whether this finger is dragging the divider or scrolling the page.
      pendingRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    draggingRef.current = true;
    setFromClientX(e.clientX);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      setPosition((p) => Math.max(0, p - 4));
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      setPosition((p) => Math.min(100, p + 4));
    } else if (e.key === "PageDown") {
      e.preventDefault();
      setPosition((p) => Math.max(0, p - 20));
    } else if (e.key === "PageUp") {
      e.preventDefault();
      setPosition((p) => Math.min(100, p + 20));
    } else if (e.key === "Home") {
      e.preventDefault();
      setPosition(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setPosition(100);
    }
  };

  const shown = Math.round(position);
  const valueText =
    shown <= 0
      ? `${afterLabel} photo only`
      : shown >= 100
        ? `${beforeLabel} photo only`
        : `${shown} percent ${beforeLabel.toLowerCase()}, ${100 - shown} percent ${afterLabel.toLowerCase()}`;

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      className={`relative ${aspectClass} w-full overflow-hidden rounded-2xl border border-surface-border bg-surface/60 select-none touch-pan-y ${
        className ?? ""
      }`}
    >
      <Image
        src={afterSrc}
        alt={afterAlt}
        fill
        sizes="(min-width: 1024px) 60vw, 100vw"
        className="object-cover pointer-events-none"
      />

      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        {/* next/image refuses a width of its own next to `fill`, so the crop is on a box around it. */}
        <div
          className="absolute inset-0"
          style={
            beforeCrop
              ? {
                  width: `${100 / beforeCrop.w}%`,
                  height: `${100 / beforeCrop.h}%`,
                  maxWidth: "none",
                  left: `${(-beforeCrop.x / beforeCrop.w) * 100}%`,
                  top: `${(-beforeCrop.y / beforeCrop.h) * 100}%`,
                  right: "auto",
                  bottom: "auto",
                }
              : undefined
          }
        >
          <Image
            src={beforeSrc}
            alt={beforeAlt}
            fill
            sizes="(min-width: 1024px) 60vw, 100vw"
            className="object-cover"
          />
        </div>
      </div>

      <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm pointer-events-none">
        {beforeLabel}
      </span>
      <span className="absolute top-3 right-3 rounded-full bg-primary/90 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm pointer-events-none">
        {afterLabel}
      </span>

      <div
        aria-hidden
        className="absolute inset-y-0 w-0.5 bg-white pointer-events-none"
        style={{ left: `${position}%`, transform: "translateX(-50%)" }}
      />

      <button
        type="button"
        role="slider"
        aria-label="Before and after comparison slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        onKeyDown={onKeyDown}
        className="absolute top-1/2 grid h-11 w-11 before:absolute before:-inset-1 before:content-[''] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-primary text-white shadow-glow cursor-grab active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-white"
        style={{ left: `${position}%` }}
      >
        <ChevronsLeftRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}
