import type { PrismaClient } from "@prisma/client";

/**
 * CRM settings and the per-module "who is the source of truth" switches.
 *
 * Every module starts on "jobber": Jobber owns the data and the CRM shows a
 * copy refreshed by the import. The owner flips a module to "crm" when he is
 * ready to run it here; from then on the import leaves that module alone.
 *
 * All reads fail SAFE: a missing table or unreachable database returns the
 * default, which is always the cautious value (Jobber owns it, messaging is
 * in test mode).
 */

export const CRM_MODULES = [
  "clients",
  "requests",
  "quotes",
  "jobs",
  "inbox",
  "invoices",
] as const;
export type CrmModule = (typeof CRM_MODULES)[number];
export type ModuleSource = "jobber" | "crm";

export const MODULE_LABEL: Record<CrmModule, string> = {
  clients: "Clients and properties",
  requests: "Requests",
  quotes: "Quotes",
  jobs: "Jobs, visits and schedule",
  inbox: "Inbox replies to clients",
  invoices: "Invoices and payments",
};

export const MODULE_HELP: Record<CrmModule, string> = {
  clients:
    "On Jobber: names, phones, emails and addresses that came from Jobber are locked here and refreshed by the import. On CRM: you edit them here and the import stops updating clients.",
  requests:
    "On Jobber: the website request form keeps going where it goes today, and you can enter requests here by hand. On CRM: the website form lands in Requests here.",
  quotes:
    "On Jobber: you can build and send quotes here to try them, but every message stays a test and goes to the owner, never the client. On CRM: quote emails, texts and follow-ups reach clients (messaging must also be live).",
  jobs:
    "On Jobber: you can build jobs, a schedule and routes here and send a day to the crew app when you choose, and Jobber stays your record of what is booked. On CRM: this schedule is the record, and the menu marks Jobs as live.",
  inbox:
    "On Jobber: replies you write in the Inbox stay a test and go to the owner, never the client, and incoming texts are still shown. On CRM: replies you send from the Inbox reach the client (messaging must also be live).",
  invoices:
    "On Jobber: you can build invoices, log payments and try the client pay page here, but invoice emails, texts and receipts stay a test and go to the owner, never the client. Keep billing in Jobber, and do not bill the same work in both. On CRM: invoices, reminders and receipts reach clients (messaging must also be live), and the client page counts what is owed from here.",
};

/** Modules whose screens exist. Later phases add to this list. */
export const LIVE_MODULES: CrmModule[] = ["clients", "requests", "quotes", "jobs", "inbox", "invoices"];

const moduleKey = (m: CrmModule) => `module.${m}`;

export async function getSetting<T>(
  db: PrismaClient,
  key: string,
  fallback: T
): Promise<T> {
  try {
    const row = await db.crmSetting.findUnique({ where: { key } });
    return row ? (row.value as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setSetting(
  db: PrismaClient,
  key: string,
  value: unknown,
  updatedBy?: string | null
): Promise<void> {
  const json = value as object;
  await db.crmSetting.upsert({
    where: { key },
    create: { key, value: json, updatedBy: updatedBy ?? null },
    update: { value: json, updatedBy: updatedBy ?? null },
  });
}

export async function moduleSources(
  db: PrismaClient
): Promise<Record<CrmModule, ModuleSource>> {
  const out = Object.fromEntries(
    CRM_MODULES.map((m) => [m, "jobber"])
  ) as Record<CrmModule, ModuleSource>;
  try {
    const rows = await db.crmSetting.findMany({
      where: { key: { in: CRM_MODULES.map(moduleKey) } },
    });
    for (const r of rows) {
      const m = r.key.slice("module.".length) as CrmModule;
      if (r.value === "crm") out[m] = "crm";
    }
  } catch {
    // defaults stand
  }
  return out;
}

export async function moduleSource(
  db: PrismaClient,
  m: CrmModule
): Promise<ModuleSource> {
  return (await getSetting<string>(db, moduleKey(m), "jobber")) === "crm"
    ? "crm"
    : "jobber";
}

export async function setModuleSource(
  db: PrismaClient,
  m: CrmModule,
  source: ModuleSource,
  updatedBy?: string | null
): Promise<void> {
  await setSetting(db, moduleKey(m), source, updatedBy);
}
