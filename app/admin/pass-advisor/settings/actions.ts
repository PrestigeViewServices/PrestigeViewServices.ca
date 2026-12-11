"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/app/admin/crm/actions";
import { requireRole } from "@/lib/auth";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { getConfig, saveConfig } from "@/lib/pass-advisor/server/store";
import { SETTINGS_SECTIONS, isSectionId, parseSection, problemMessage, resetSection } from "@/lib/pass-advisor/settings-form";
import type { Fields } from "@/lib/pass-advisor/settings-form";

/**
 * The Save and Reset buttons on the Scout Settings screen.
 *
 * One section is saved at a time: the saved settings are read, only that
 * section's values are replaced with what was typed, and the whole thing goes
 * through the store, which checks it before saving. Anything wrong comes back
 * as a list in plain words and nothing is saved.
 */

const SIGN_IN = "Your sign-in does not allow changing these settings. Sign in as an admin or a manager and try again.";
const LOST = "This form lost track of its section. Reload the page and try again.";

/** The signed-in person's name for the activity log, or null when the role is not allowed. */
async function actor(): Promise<string | null> {
  try {
    const session = await requireRole(["ultimate_admin", "admin", "manager"]);
    return session.name;
  } catch {
    return null;
  }
}

/** The posted form as plain text. An uploaded file is never a setting. */
function fieldsOf(fd: FormData): Fields {
  const out: Fields = {};
  fd.forEach((value, key) => {
    if (typeof value === "string") out[key] = value;
  });
  return out;
}

/** Save one section, or put it back to the starting values when the Reset button was pressed. */
export async function saveSectionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const by = await actor();
    if (by === null) return { ok: false, message: SIGN_IN };

    const fields = fieldsOf(fd);
    const section = fields.section;
    if (!isSectionId(section)) return { ok: false, message: LOST };
    const title = SETTINGS_SECTIONS.find((s) => s.id === section)?.title ?? "This section";
    const reset = fields.intent === "reset";

    const config = await getConfig();
    const draft = reset ? resetSection(section, config) : parseSection(section, config, fields);
    if (draft.problems.length > 0) return { ok: false, message: problemMessage(draft.problems) };

    const saved = await saveConfig(draft.config, by);
    if (!saved.ok) return { ok: false, message: problemMessage(saved.problems) };

    // Every Scout page reads the settings, so they are all refreshed together.
    revalidatePath(SCOUT_PATH, "layout");
    return {
      ok: true,
      message: reset
        ? `${title} is back to the starting values. The next plan uses them. To plan again now, press Refresh on Today.`
        : `${title} saved. The next plan uses it. To plan again now, press Refresh on Today.`,
    };
  } catch (err) {
    // The log line carries the error only: no settings, no customer data.
    console.error(`${SCOUT_NAME} settings save failed:`, err instanceof Error ? err.message : "unknown error");
    return { ok: false, message: "Something went wrong and nothing was saved. Try again in a minute." };
  }
}
