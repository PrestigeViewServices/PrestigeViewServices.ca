import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createUndoQueue, type UndoEntry } from "../components/ui2/undo";
import { createHold, holdProgress } from "../components/ui2/hold";
import { EASE, MS, feedbackTransition, panelTransition } from "../components/ui2/motion";
import { V2_NAV, V2_NAV_MAX } from "../components/v2/nav";

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 1000;
  let nextHandle = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      now: () => now,
      set: (fn: () => void, ms: number) => {
        const handle = nextHandle++;
        timers.set(handle, { at: now + ms, fn });
        return handle;
      },
      clear: (handle: unknown) => {
        timers.delete(handle as number);
      },
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
    waiting: () => timers.size,
  };
}

function recorder() {
  const log: string[] = [];
  const action = (name: string) => ({
    label: name,
    apply: () => void log.push(`apply ${name}`),
    commit: () => void log.push(`commit ${name}`),
    revert: () => void log.push(`revert ${name}`),
  });
  return { log, action };
}

// ---- Undo ---------------------------------------------------------------------

test("undo: the change shows at once and becomes permanent only after the window", () => {
  const clock = fakeClock();
  const { log, action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers });

  q.run(action("A"));
  assert.deepEqual(log, ["apply A"]);
  assert.equal(q.pending()?.label, "A");
  assert.equal(q.pending()?.expiresAt, 1000 + 6000);

  clock.advance(5999);
  assert.deepEqual(log, ["apply A"], "not committed one millisecond early");
  clock.advance(1);
  assert.deepEqual(log, ["apply A", "commit A"]);
  assert.equal(q.pending(), null);
});

test("undo: taking it back inside the window reverts and never commits", () => {
  const clock = fakeClock();
  const { log, action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers });

  q.run(action("A"));
  clock.advance(3000);
  assert.equal(q.undo(), true);
  assert.deepEqual(log, ["apply A", "revert A"]);
  assert.equal(clock.waiting(), 0, "the timer is gone");
  clock.advance(60_000);
  assert.deepEqual(log, ["apply A", "revert A"]);
  assert.equal(q.undo(), false, "nothing left to undo");
});

test("undo: after the window it is too late", () => {
  const clock = fakeClock();
  const { log, action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers });
  q.run(action("A"));
  clock.advance(6000);
  assert.equal(q.undo(), false);
  assert.deepEqual(log, ["apply A", "commit A"]);
});

test("undo: a second action commits the first right away and gets its own full window", () => {
  const clock = fakeClock();
  const { log, action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers });

  q.run(action("A"));
  clock.advance(2000);
  q.run(action("B"));
  assert.deepEqual(log, ["apply A", "commit A", "apply B"]);
  clock.advance(5999);
  assert.equal(q.pending()?.label, "B");
  clock.advance(1);
  assert.deepEqual(log, ["apply A", "commit A", "apply B", "commit B"]);
  assert.equal(clock.waiting(), 0);
});

test("undo: flush commits now, once (leaving the page)", () => {
  const clock = fakeClock();
  const { log, action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers });
  q.run(action("A"));
  q.flush();
  q.flush();
  clock.advance(10_000);
  assert.deepEqual(log, ["apply A", "commit A"]);
});

test("undo: the toast is told when something starts waiting and when it stops", () => {
  const clock = fakeClock();
  const seen: (UndoEntry | null)[] = [];
  const { action } = recorder();
  const q = createUndoQueue({ windowMs: 6000, timers: clock.timers, onChange: (e) => seen.push(e) });
  q.run(action("A"));
  q.undo();
  q.run(action("B"));
  clock.advance(6000);
  assert.deepEqual(seen.map((e) => e?.label ?? null), ["A", null, "B", null]);
  assert.notEqual(seen[0]?.id, seen[2]?.id);
});

test("undo: a failed save puts the change back", async () => {
  const clock = fakeClock();
  const log: string[] = [];
  const errors: string[] = [];
  const q = createUndoQueue({
    windowMs: 6000,
    timers: clock.timers,
    onError: (e, entry) => errors.push(`${entry.label}: ${(e as Error).message}`),
  });

  q.run({ label: "sync", commit: () => { throw new Error("offline"); }, revert: () => void log.push("revert sync") });
  clock.advance(6000);
  assert.deepEqual(log, ["revert sync"]);

  q.run({ label: "async", commit: () => Promise.reject(new Error("offline")), revert: () => void log.push("revert async") });
  clock.advance(6000);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(log, ["revert sync", "revert async"]);
  assert.deepEqual(errors, ["sync: offline", "async: offline"]);
});

// ---- Hold to delete -------------------------------------------------------------

test("hold: deletes only after the full hold time, once", () => {
  const clock = fakeClock();
  let done = 0;
  const hold = createHold({ holdMs: 900, onComplete: () => done++, timers: clock.timers });

  hold.start();
  assert.equal(hold.holding(), true);
  clock.advance(899);
  assert.equal(done, 0);
  clock.advance(1);
  assert.equal(done, 1);
  assert.equal(hold.holding(), false);
  clock.advance(5000);
  assert.equal(done, 1);
  assert.equal(hold.cancel(), false, "letting go after it fired does nothing");
});

test("hold: letting go early cancels, and the next press starts from zero", () => {
  const clock = fakeClock();
  let done = 0;
  const hold = createHold({ holdMs: 900, onComplete: () => done++, timers: clock.timers });

  hold.start();
  clock.advance(850);
  assert.equal(hold.cancel(), true);
  clock.advance(5000);
  assert.equal(done, 0, "a stray tap never deletes");
  assert.equal(clock.waiting(), 0);

  hold.start();
  clock.advance(850);
  assert.equal(done, 0, "the earlier 850 ms do not count");
  clock.advance(50);
  assert.equal(done, 1);
});

test("hold: a second press while holding does not restart the clock", () => {
  const clock = fakeClock();
  let done = 0;
  const hold = createHold({ holdMs: 900, onComplete: () => done++, timers: clock.timers });
  hold.start();
  clock.advance(600);
  hold.start();
  clock.advance(300);
  assert.equal(done, 1);
});

test("hold: progress runs from 0 to 1", () => {
  assert.equal(holdProgress(0, 0, 900), 0);
  assert.equal(holdProgress(0, 450, 900), 0.5);
  assert.equal(holdProgress(0, 900, 900), 1);
  assert.equal(holdProgress(0, 5000, 900), 1);
  assert.equal(holdProgress(100, 50, 900), 0);
  const clock = fakeClock();
  const hold = createHold({ holdMs: 900, onComplete: () => undefined, timers: clock.timers });
  assert.equal(hold.progress(), 0);
  hold.start();
  clock.advance(450);
  assert.equal(hold.progress(), 0.5);
});

// ---- Timings and house rules ------------------------------------------------------

test("kit timings are the shared tokens", () => {
  assert.deepEqual(MS, { feedback: 120, feedbackMax: 160, panel: 240, panelMax: 280, undoWindow: 6000, holdToDelete: 900 });
  assert.deepEqual(EASE.out, [0.2, 0, 0, 1]);
  assert.deepEqual(EASE.inOut, [0.4, 0, 0.2, 1]);
  assert.deepEqual(feedbackTransition(false), { duration: 0.12, ease: [0.2, 0, 0, 1] });
  assert.deepEqual(panelTransition(false), { duration: 0.24, ease: [0.2, 0, 0, 1] });
});

test("reduced motion means no movement", () => {
  assert.deepEqual(feedbackTransition(true), { duration: 0 });
  assert.deepEqual(panelTransition(true), { duration: 0 });
});

test("every moving kit piece asks about reduced motion", () => {
  const dir = join(process.cwd(), "components/ui2");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(join(dir, file), "utf8");
    if (!src.includes('from "framer-motion"')) continue;
    assert.ok(src.includes("useReducedMotion"), `${file} animates with Framer Motion but never checks reduced motion`);
  }
});

test("the header keeps to five menu items", () => {
  assert.ok(V2_NAV.length <= V2_NAV_MAX && V2_NAV_MAX === 5);
  for (const item of V2_NAV) {
    assert.ok(item.href.startsWith("/") && !item.href.startsWith("/v2"), `${item.href}: link the real address`);
    assert.notEqual(item.href, "/quote", "the quote button is separate, not a menu item");
  }
});

test("new design files use no long dashes and no blur or gradient text", () => {
  const roots = ["components/ui2", "components/v2", "app/(v2)", "styles", "docs/V2-ARCHITECTURE.md", "docs/decisions/web-foundation.md"];
  const files: string[] = [];
  const walk = (p: string) => {
    const full = join(process.cwd(), p);
    let entries: string[] | null = null;
    try {
      entries = readdirSync(full);
    } catch {
      files.push(p);
      return;
    }
    for (const e of entries) walk(join(p, e));
  };
  roots.forEach(walk);
  assert.ok(files.length > 20);
  for (const f of files) {
    const src = readFileSync(join(process.cwd(), f), "utf8");
    assert.ok(!/[\u2013\u2014]/.test(src), `${f} has an en dash or em dash`);
    assert.ok(!/backdrop-blur|bg-clip-text/.test(src), `${f} uses blur or gradient text`);
  }
});
