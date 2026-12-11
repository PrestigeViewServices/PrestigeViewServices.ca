"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/app/admin/crm/actions";
import { requireRole } from "@/lib/auth";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { cloneConfig } from "@/lib/pass-advisor/defaults";
import { parseRoutesCsv } from "@/lib/pass-advisor/routes-csv";
import { getConfig, saveConfig } from "@/lib/pass-advisor/server/store";
import {
  applyRouteForm, applyWalkwayForm, mergeImportedRoutes, problemMessage, removeRoute, removeWalkway,
} from "@/lib/pass-advisor/settings-form";
import type { Fields } from "@/lib/pass-advisor/settings-form";
import type { Config } from "@/lib/pass-advisor/types";

/**
 * The buttons on the Scout Routes screen: save, add and remove a route or a
 * walkway route, and import the route table from a spreadsheet.
 *
 * Each one reads the saved settings, changes only the route table, and saves
 * through the store, which checks everything first. Anything wrong comes back
 * as a list in plain words and nothing is saved.
 */

const SIGN_IN = "Your sign-in does not allow changing the routes. Sign in as an admin or a manager and try again.";
const AFTER = "The next plan uses the new table. To plan again now, press Refresh on Today.";

/** A route table is a few kilobytes. Anything this big is the wrong file. A typing guard, not a service rule. */
const MAX_CSV_BYTES = 200_000;

/** The signed-in person's name for the activity log, or null when the role is not allowed. */
async function actor(): Promise<string | null> {
  try {
    const session = await requireRole(["ultimate_admin", "admin", "manager"]);
    return session.name;
  } catch {
    return null;
  }
}

/** The posted form as plain text. */
function fieldsOf(fd: FormData): Fields {
  const out: Fields = {};
  fd.forEach((value, key) => {
    if (typeof value === "string") out[key] = value;
  });
  return out;
}

function crashed(err: unknown): FormState {
  // The log line carries the error only: no routes, no customer data.
  console.error(`${SCOUT_NAME} routes save failed:`, err instanceof Error ? err.message : "unknown error");
  return { ok: false, message: "Something went wrong and nothing was saved. Try again in a minute." };
}

/** Check and save the changed settings. Returns the problems as a form answer, or null when it saved. */
async function store(config: Config, by: string): Promise<FormState> {
  const saved = await saveConfig(config, by);
  if (!saved.ok) return { ok: false, message: problemMessage(saved.problems) };
  // Every Scout page reads the routes, so they are all refreshed together.
  revalidatePath(SCOUT_PATH, "layout");
  return null;
}

/** Save a route, add a new one (no id), or remove one (the Remove button). */
export async function saveRouteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    if (by === null) return { ok: false, message: SIGN_IN };
    const fields = fieldsOf(fd);
    const config = await getConfig();

    if (fields.intent === "remove") {
      const result = removeRoute(config, (fields.id ?? "").trim());
      if (result.problems.length > 0) return { ok: false, message: problemMessage(result.problems) };
      const refused = await store(result.config, by);
      if (refused) return refused;
      return { ok: true, message: `Removed: ${result.route ? result.route.name : "the route"}. ${AFTER}` };
    }

    const adding = (fields.id ?? "").trim() === "";
    const result = applyRouteForm(config, fields);
    if (result.problems.length > 0 || !result.route) {
      return { ok: false, message: problemMessage(result.problems.length > 0 ? result.problems : ["The route could not be read. Reload the page and try again."]) };
    }
    const refused = await store(result.config, by);
    if (refused) return refused;
    return { ok: true, message: `${adding ? "Added" : "Saved"}: ${result.route.name}. ${AFTER}` };
  } catch (err) {
    return crashed(err);
  }
}

/** The same for a walkway route. */
export async function saveWalkwayAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    if (by === null) return { ok: false, message: SIGN_IN };
    const fields = fieldsOf(fd);
    const config = await getConfig();

    if (fields.intent === "remove") {
      const result = removeWalkway(config, (fields.id ?? "").trim());
      if (result.problems.length > 0) return { ok: false, message: problemMessage(result.problems) };
      const refused = await store(result.config, by);
      if (refused) return refused;
      return { ok: true, message: `Removed: ${result.route ? result.route.name : "the walkway route"}. ${AFTER}` };
    }

    const adding = (fields.id ?? "").trim() === "";
    const result = applyWalkwayForm(config, fields);
    if (result.problems.length > 0 || !result.route) {
      return { ok: false, message: problemMessage(result.problems.length > 0 ? result.problems : ["The walkway route could not be read. Reload the page and try again."]) };
    }
    const refused = await store(result.config, by);
    if (refused) return refused;
    return { ok: true, message: `${adding ? "Added" : "Saved"}: ${result.route.name}. ${AFTER}` };
  } catch (err) {
    return crashed(err);
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Import the route table from pasted text or a chosen file. With any mistake
 * in the file nothing is imported. Otherwise the file's routes are added to
 * the table, or replace it when the replace box is ticked.
 */
export async function importRoutesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    if (by === null) return { ok: false, message: SIGN_IN };

    const pasted = String(fd.get("csv") ?? "");
    const upload = fd.get("file");
    // A file box left empty still posts an empty file.
    const file = upload !== null && typeof upload !== "string" && upload.size > 0 ? upload : null;
    if (file && pasted.trim() !== "") {
      return { ok: false, message: "Nothing was imported. Use the box or the file, not both: clear one of them and try again." };
    }
    let text = pasted;
    if (file) {
      if (file.size > MAX_CSV_BYTES) {
        return { ok: false, message: `Nothing was imported. That file is ${Math.round(file.size / 1000)} KB, far bigger than a route table. Check that it is the right file.` };
      }
      text = await file.text();
    }
    if (text.length > MAX_CSV_BYTES) return { ok: false, message: "Nothing was imported. That is far more text than a route table. Check what was pasted." };
    if (text.trim() === "") return { ok: false, message: "Nothing to import yet. Paste the table into the box, or choose a file." };

    const config = await getConfig();
    const parsed = parseRoutesCsv(text, config);
    if (parsed.errors.length > 0) {
      const head = `Nothing was imported. ${parsed.errors.length === 1 ? "One thing" : `${parsed.errors.length} things`} to fix in the file:`;
      return { ok: false, message: [head, ...parsed.errors, ...parsed.warnings.map((w) => `Also worth a look: ${w}`)].join("\n") };
    }
    if (parsed.routes.length === 0) return { ok: false, message: "Nothing was imported. The file has no routes in it." };

    const replace = fd.get("replace") !== null;
    const merged = mergeImportedRoutes(config.routes, parsed.routes, replace);
    const draft = cloneConfig(config);
    draft.routes = merged.routes;
    const saved = await saveConfig(draft, by);
    if (!saved.ok) {
      const head = "Nothing was imported. The file was read, but the route table it makes does not pass the settings check:";
      return { ok: false, message: [head, ...saved.problems].join("\n") };
    }
    revalidatePath(SCOUT_PATH, "layout");

    const count = plural(parsed.routes.length, "route", "routes");
    const lines = [
      replace
        ? `Imported. The route table is now the ${count} from the file. ${AFTER}`
        : `Imported. ${count} added, so the table now has ${merged.routes.length}. ${AFTER}`,
    ];
    if (merged.doubles > 0) {
      lines.push(
        `${plural(merged.doubles, "added route shares", "added routes share")} a unit and route set with a route that was already here. If that is the same route twice, remove one, or import again with the replace box ticked.`,
      );
    }
    for (const w of parsed.warnings) lines.push(`Worth a look: ${w}`);
    return { ok: true, message: lines.join("\n") };
  } catch (err) {
    return crashed(err);
  }
}
