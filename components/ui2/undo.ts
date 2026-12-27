/**
 * The undo queue behind useUndo and UndoToast. Pure, so it is unit tested
 * with a fake clock (tests/ui2-kit.test.ts).
 *
 * The idea: do the thing on screen at once (optimistic), give the person a
 * few seconds to take it back, and only then make it permanent.
 *
 *   run(action)   action.apply() runs now. After the window, action.commit()
 *                 runs (the real save or delete).
 *   undo()        inside the window: the timer stops, action.revert() runs,
 *                 commit never happens.
 *   flush()       makes the waiting action permanent right now (leaving the
 *                 page, or a second action starting).
 *
 * Only one action waits at a time. Starting a second one commits the first
 * immediately: two overlapping "Undo" offers confuse more than they help.
 * If commit fails, revert() runs so the screen matches the truth again.
 */

export type UndoAction = {
  /** What the toast says, e.g. "Photo removed". */
  label: string;
  /** The on-screen change, done at once. */
  apply?: () => void;
  /** The permanent change, done after the window. */
  commit: () => void | Promise<void>;
  /** Puts the screen back. Called by undo(), and when commit fails. */
  revert: () => void;
};

export type UndoEntry = {
  id: number;
  label: string;
  startedAt: number;
  expiresAt: number;
};

export type UndoTimers = {
  now: () => number;
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

export type UndoQueue = {
  run: (action: UndoAction) => number;
  undo: () => boolean;
  flush: () => void;
  pending: () => UndoEntry | null;
};

const realTimers: UndoTimers = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createUndoQueue(options: {
  windowMs: number;
  timers?: UndoTimers;
  /** Called whenever the waiting action changes (to show or hide the toast). */
  onChange?: (pending: UndoEntry | null) => void;
  /** Called when a commit fails, after the change was reverted. */
  onError?: (error: unknown, entry: UndoEntry) => void;
}): UndoQueue {
  const { windowMs, onChange, onError } = options;
  const timers = options.timers ?? realTimers;
  let nextId = 1;
  let current: { entry: UndoEntry; action: UndoAction; handle: unknown } | null = null;

  function commit(item: NonNullable<typeof current>) {
    const failed = (error: unknown) => {
      try {
        item.action.revert();
      } finally {
        onError?.(error, item.entry);
      }
    };
    try {
      const result = item.action.commit();
      if (result && typeof (result as Promise<void>).then === "function") {
        (result as Promise<void>).then(undefined, failed);
      }
    } catch (error) {
      failed(error);
    }
  }

  function settle() {
    if (!current) return;
    const item = current;
    timers.clear(item.handle);
    current = null;
    onChange?.(null);
    commit(item);
  }

  return {
    run(action) {
      settle();
      action.apply?.();
      const startedAt = timers.now();
      const entry: UndoEntry = {
        id: nextId++,
        label: action.label,
        startedAt,
        expiresAt: startedAt + windowMs,
      };
      const handle = timers.set(() => {
        if (current?.entry.id === entry.id) settle();
      }, windowMs);
      current = { entry, action, handle };
      onChange?.(entry);
      return entry.id;
    },
    undo() {
      if (!current) return false;
      const item = current;
      timers.clear(item.handle);
      current = null;
      item.action.revert();
      onChange?.(null);
      return true;
    },
    flush: settle,
    pending: () => current?.entry ?? null,
  };
}
