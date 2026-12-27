/**
 * Press-and-hold timing behind HoldToDelete. Pure, unit tested with a fake
 * clock (tests/ui2-kit.test.ts).
 *
 * A delete only happens when the press lasts the whole hold time. Letting go
 * early cancels it, with nothing done. It fires once per press.
 */

export type HoldTimers = {
  now: () => number;
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

export type Hold = {
  /** Finger or mouse button went down. */
  start: () => void;
  /** Let go, moved away, or the press was interrupted. True when a hold was cancelled. */
  cancel: () => boolean;
  holding: () => boolean;
  /** 0 to 1: how much of the hold is done. */
  progress: () => number;
};

const realTimers: HoldTimers = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** 0 to 1, how far through the hold a press is. */
export function holdProgress(startedAt: number, now: number, holdMs: number): number {
  if (holdMs <= 0) return 1;
  return Math.min(1, Math.max(0, (now - startedAt) / holdMs));
}

export function createHold(options: {
  holdMs: number;
  onComplete: () => void;
  timers?: HoldTimers;
}): Hold {
  const { holdMs, onComplete } = options;
  const timers = options.timers ?? realTimers;
  let startedAt: number | null = null;
  let handle: unknown = null;

  return {
    start() {
      if (startedAt !== null) return; // a second finger does not restart the clock
      startedAt = timers.now();
      handle = timers.set(() => {
        startedAt = null;
        handle = null;
        onComplete();
      }, holdMs);
    },
    cancel() {
      if (startedAt === null) return false;
      timers.clear(handle);
      startedAt = null;
      handle = null;
      return true;
    },
    holding: () => startedAt !== null,
    progress: () => (startedAt === null ? 0 : holdProgress(startedAt, timers.now(), holdMs)),
  };
}
