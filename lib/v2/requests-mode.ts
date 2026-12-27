import { getDb } from "@/lib/db";
import { moduleSource } from "@/lib/crm/settings";

/**
 * Where website requests go today: "crm" (the site's own request address,
 * /api/crm/request) or "aurora" (the Aurora form, the default).
 *
 * The same question, asked the same way, as the current form asks it
 * (components/lead-form.tsx): no database, or any error, means "aurora".
 * Server only.
 */
export async function requestsMode(): Promise<"crm" | "aurora"> {
  try {
    const db = getDb();
    return !!db && (await moduleSource(db, "requests")) === "crm" ? "crm" : "aurora";
  } catch {
    return "aurora";
  }
}
