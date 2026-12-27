import { AuroraLeadForm } from "@/components/AuroraLeadForm";
import { CrmRequestForm } from "@/components/crm-public/request-form";
import { getDb } from "@/lib/db";
import { crmOn } from "@/lib/crm/enabled";
import { moduleSource } from "@/lib/crm/settings";

/**
 * The lead form used across the public site. While Requests are run from
 * Jobber (the default) this is the Aurora form, exactly as before. Once an
 * owner switches Requests to the CRM it becomes the site's own form, which
 * files straight into CRM Requests.
 *
 * With the CRM switched off (lib/crm/enabled.ts) it is always the Aurora
 * form, whatever the saved setting says, and the database is not asked.
 *
 * Reads fail safe: no database, or any error, means the Aurora form.
 * Flipping the switch revalidates every public page (see setModuleSourceAction).
 */
export async function LeadForm({ id = "quote-form", eager = false, className }: { id?: string; eager?: boolean; className?: string }) {
  let onCrm = false;
  try {
    const db = crmOn() ? getDb() : null;
    onCrm = !!db && (await moduleSource(db, "requests")) === "crm";
  } catch {
    onCrm = false;
  }
  return onCrm ? <CrmRequestForm id={id} className={className} /> : <AuroraLeadForm id={id} eager={eager} className={className} />;
}
