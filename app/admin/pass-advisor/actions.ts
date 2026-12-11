"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/app/admin/crm/actions";
import { requireRole } from "@/lib/auth";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { measurementTime } from "@/lib/pass-advisor/run-shared";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { OnCallBooking, TownId } from "@/lib/pass-advisor/types";
import type { RunTrigger, ScoutView, StormRecord } from "@/lib/pass-advisor/server/records";
import { runScout } from "@/lib/pass-advisor/server/run";
import { addMeasurement, approveStorm, deleteMeasurement, loadView, setStormState } from "@/lib/pass-advisor/server/store";

/**
 * The buttons on the Scout "Today" screen. Every action checks the sign-in
 * first, RETURNS its outcome (never throws to the page), saves what the
 * dispatcher said, then asks the rules engine for a fresh plan. No action
 * here works out a plan number itself.
 */

/** Typing sanity only, not service rules: a depth or a booking count far outside these is a slip of the thumb. */
const MAX_MEASURED_CM = 150;
const MAX_ON_CALL_STOPS = 200;
const MAX_NOTE_CHARS = 200;

const SIZES: OnCallBooking["size"][] = ["one_car", "two_car", "three_plus", "long_rural"];

const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

/** Thrown by actor() when nobody is signed in or the role is not allowed. */
class SignInNeeded extends Error {}

/**
 * What the browser is told when an action threw. The error itself goes to the
 * server log only, never to the page: its text can name tables or files.
 */
function fail(err: unknown): FormState {
  if (err instanceof SignInNeeded) return { ok: false, message: "Please sign in again." };
  // The log line carries the error only: no form values, no customer data.
  console.error(`${SCOUT_NAME} action failed:`, err instanceof Error ? err.message : "unknown error");
  return { ok: false, message: "Something went wrong. Try again in a minute." };
}

/** The signed-in person's name for the activity log. Throws SignInNeeded when the role is not allowed. */
async function actor(): Promise<string> {
  try {
    const session = await requireRole(["ultimate_admin", "admin", "manager"]);
    return session.name;
  } catch {
    throw new SignInNeeded();
  }
}

function isTown(v: string): v is TownId {
  return (TOWNS as string[]).includes(v);
}

function isSize(v: string): v is OnCallBooking["size"] {
  return (SIZES as string[]).includes(v);
}

/** Ask the rules engine for a new plan after a change, and say so plainly when that part failed. */
async function replan(trigger: RunTrigger, by: string, okMessage: string): Promise<FormState> {
  const res = await runScout({ trigger, by });
  revalidatePath(SCOUT_PATH);
  if (!res.ok) return { ok: false, message: `Saved, but the plan could not be updated: ${res.error}` };
  return { ok: true, message: okMessage };
}

/** The open snow event the page was showing, with the newest plan. An error line when it has moved on. */
async function currentStorm(stormId: string): Promise<{ view: ScoutView; storm: StormRecord } | { error: string }> {
  if (!stormId) return { error: "There is no snow event to change yet." };
  const view = await loadView(Date.now());
  if (!view) return { error: "The database is not set up, so nothing can be saved." };
  const storm = view.storm;
  if (!storm || storm.id !== stormId || storm.status !== "open") {
    return { error: "That snow event is no longer the one being worked. Reload the page and try again." };
  }
  return { view, storm };
}

/** The Refresh button: pull the weather now and plan again. */
export async function refreshAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const res = await runScout({ trigger: "manual", forcePull: true, by });
    revalidatePath(SCOUT_PATH);
    if (!res.ok) return { ok: false, message: `Could not refresh: ${res.error}` };
    return {
      ok: true,
      message: res.pulled ? "Weather pulled and plan updated." : "Plan updated. The weather was pulled minutes ago, so it was not pulled again.",
    };
  } catch (err) {
    return fail(err);
  }
}

/** The "Done" switch on a pass: adds or removes the pass in the storm state, then plans again. */
export async function setPassDoneAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = s(fd, "stormId");
    const passId = s(fd, "passId");
    const done = s(fd, "done") === "true";
    if (!passId) return { ok: false, message: "That pass could not be found. Reload the page and try again." };
    const cur = await currentStorm(stormId);
    if ("error" in cur) return { ok: false, message: cur.error };

    const ids = cur.storm.state.donePassIds.filter((id) => id !== passId);
    if (done) {
      const run = cur.view.run;
      const planned = run ? TOWNS.flatMap((town) => run.plan.towns[town].passes.map((p) => p.id)) : [];
      if (!planned.includes(passId)) return { ok: false, message: "That pass is no longer in the plan. Reload the page and try again." };
      ids.push(passId);
    }
    await setStormState(stormId, { donePassIds: ids }, by);
    return await replan("state", by, done ? "Marked done." : "Marked not done.");
  } catch (err) {
    return fail(err);
  }
}

/** The breakdown switch: one unit down or back, then plan again on the right route set. */
export async function setUnitDownAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = s(fd, "stormId");
    const unit = s(fd, "unit");
    const down = s(fd, "down") === "true";
    const cur = await currentStorm(stormId);
    if ("error" in cur) return { ok: false, message: cur.error };
    if (!cur.view.config.units.some((u) => u.id === unit)) return { ok: false, message: "That unit is not in the fleet list." };

    const list = cur.storm.state.down.filter((u) => u !== unit);
    if (down) list.push(unit);
    await setStormState(stormId, { down: list }, by);
    const message = down
      ? `${unit} is marked down. The plan now uses the breakdown routes.`
      : list.length === 0
        ? `${unit} is back. The plan is on the normal routes again.`
        : `${unit} is back. ${list.join(", ")} still down.`;
    return await replan("breakdown", by, message);
  } catch (err) {
    return fail(err);
  }
}

/** "Measured at the yard": save a depth, then plan again. Measured always beats forecast. */
export async function addMeasurementAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const town = s(fd, "town");
    if (!isTown(town)) return { ok: false, message: "Pick the town." };
    const raw = s(fd, "cm").replace(",", ".");
    const cm = Number(raw);
    if (raw === "" || !Number.isFinite(cm) || cm < 0 || cm > MAX_MEASURED_CM) {
      return { ok: false, message: `Enter the total snow since it started, in centimetres, from 0 to ${MAX_MEASURED_CM}.` };
    }
    const note = s(fd, "note").slice(0, MAX_NOTE_CHARS);
    const clock = s(fd, "time");
    if (clock && !/^\d{1,2}:\d{2}$/.test(clock)) return { ok: false, message: "Enter the time like 2:30, or leave it empty for now." };

    const now = Date.now();
    const view = await loadView(now);
    if (!view) return { ok: false, message: "The database is not set up, so nothing can be saved." };
    // 11:50 p.m. typed just after midnight is last night's. A time well ahead of the clock is refused, not dated a day back.
    const when = measurementTime(now, clock, view.config.timezone);
    if (!when.ok) return { ok: false, message: when.message };
    const at = when.at;
    const depth = Math.round(cm * 10) / 10;
    await addMeasurement(note ? { town, cm: depth, at, note } : { town, cm: depth, at }, by);
    return await replan("measured", by, `Saved: ${depth} cm in ${view.config.towns[town].name}.`);
  } catch (err) {
    return fail(err);
  }
}

/** Remove a measurement typed by mistake, then plan again. */
export async function removeMeasurementAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const id = s(fd, "id");
    if (!id) return { ok: false, message: "That measurement could not be found. Reload the page and try again." };
    await deleteMeasurement(id, by);
    return await replan("measured", by, "Measurement removed.");
  } catch (err) {
    return fail(err);
  }
}

/** Plus and minus on the on-call count: one booked stop more or less, by town and driveway size. */
export async function setOnCallAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = s(fd, "stormId");
    const town = s(fd, "town");
    const size = s(fd, "size");
    const add = s(fd, "delta") !== "-1";
    if (!isTown(town) || !isSize(size)) return { ok: false, message: "Pick the town and the driveway size." };
    const cur = await currentStorm(stormId);
    if ("error" in cur) return { ok: false, message: cur.error };

    const list = [...cur.storm.state.onCall];
    if (add) {
      if (list.length >= MAX_ON_CALL_STOPS) return { ok: false, message: `${MAX_ON_CALL_STOPS} on-call stops is the most this screen will take.` };
      // Booked while the snow is falling counts as "during"; anything earlier is a pre-event booking.
      const phase = cur.view.run ? cur.view.run.plan.towns[town].phase : null;
      list.push({ town, size, when: phase === "happening" ? "during" : "pre" });
    } else {
      let at = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].town === town && list[i].size === size) {
          at = i;
          break;
        }
      }
      if (at < 0) return { ok: false, message: "Nothing of that size is booked there." };
      list.splice(at, 1);
    }
    await setStormState(stormId, { onCall: list }, by);
    return await replan("state", by, add ? "On-call stop added." : "On-call stop removed.");
  } catch (err) {
    return fail(err);
  }
}

/** "Approve and publish to crews": freezes the newest plan as the Snow Event Dispatch the crews see. */
export async function approveAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = s(fd, "stormId");
    const runId = s(fd, "runId");
    if (!stormId || !runId) return { ok: false, message: "There is no plan to publish yet." };
    const res = await approveStorm(stormId, runId, by, Date.now());
    revalidatePath(SCOUT_PATH);
    if (!res.ok) return { ok: false, message: res.error ?? "Could not publish. Reload the page and try again." };
    return { ok: true, message: "Published. Crews now see this plan in the crew app." };
  } catch (err) {
    return fail(err);
  }
}
