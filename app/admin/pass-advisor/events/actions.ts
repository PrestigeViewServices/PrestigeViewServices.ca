"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/app/admin/crm/actions";
import { requireRole } from "@/lib/auth";
import { formReader, isEmptyActual, parseActualForm } from "@/lib/pass-advisor/actual-form";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { closeStorm, getConfig, getStorm, logActual, unpublishStorm } from "@/lib/pass-advisor/server/store";

/**
 * The buttons on a Scout event page: save what was actually done, close the
 * event, and pull a dispatch back from the crews. Every action checks the
 * sign-in first and RETURNS its outcome, so a refused save shows as a line
 * under the form and never as an error page.
 */

/** Thrown by actor() when nobody is signed in or the role is not allowed. */
class SignInNeeded extends Error {}

/**
 * What the browser is told when an action threw. The error itself goes to the
 * server log only, never to the page: its text can name tables or files.
 */
function fail(err: unknown): FormState {
  if (err instanceof SignInNeeded) return { ok: false, message: "Please sign in again." };
  // The log line carries the error only: no form values, no customer data.
  console.error(`${SCOUT_NAME} event action failed:`, err instanceof Error ? err.message : "unknown error");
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

const stormIdOf = (fd: FormData) => String(fd.get("stormId") ?? "").trim();
const LOST = "This form lost track of its event. Reload the page and try again.";

/** Every Scout page reads the storm, so they are all refreshed together. */
function touch() {
  revalidatePath(SCOUT_PATH, "layout");
}

/** "What was actually done": read the typed form, and save it when every field makes sense. */
export async function logActualAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = stormIdOf(fd);
    if (!stormId) return { ok: false, message: LOST };
    const [config, storm] = await Promise.all([getConfig(), getStorm(stormId)]);
    if (!storm) return { ok: false, message: "That event was not found. Go back to Events and open it again." };
    if (storm.status === "closed") return { ok: false, message: "This event is closed, so its log can no longer be changed." };

    const result = parseActualForm(formReader(fd.entries()), {
      timezone: config.timezone,
      routeIds: config.routes.map((r) => r.id),
      unitIds: config.units.map((u) => u.id),
      townNames: { petawawa: config.towns.petawawa.name, pembroke: config.towns.pembroke.name },
    });
    if (!result.ok) return { ok: false, message: `Nothing was saved. ${result.problems.join(" ")}` };
    if (isEmptyActual(result.actual)) {
      return { ok: false, message: "Nothing was filled in, so nothing was saved. If the snow never came, type 0 for the measured snow and save." };
    }

    await logActual(stormId, result.actual, by);
    touch();
    const n = result.actual.passes.length;
    return { ok: true, message: `Saved: ${n} ${n === 1 ? "pass" : "passes"} logged. You can keep correcting it until the event is closed.` };
  } catch (err) {
    return fail(err);
  }
}

/** "Close event": work out the review from the saved log and close the storm. */
export async function closeStormAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = stormIdOf(fd);
    if (!stormId) return { ok: false, message: LOST };
    const result = await closeStorm(stormId, by, Date.now());
    if (!result.ok) return { ok: false, message: result.error ?? "The event could not be closed. Try again." };
    touch();
    return { ok: true, message: "Event closed. The review is on this page and the scorecard is updated." };
  } catch (err) {
    return fail(err);
  }
}

/** "Unpublish from crews": take the dispatch out of the crew app. */
export async function unpublishStormAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    const stormId = stormIdOf(fd);
    if (!stormId) return { ok: false, message: LOST };
    await unpublishStorm(stormId, by);
    touch();
    return { ok: true, message: "Unpublished. Crews no longer see this dispatch." };
  } catch (err) {
    return fail(err);
  }
}
