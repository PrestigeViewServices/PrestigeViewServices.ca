/**
 * One-off: make each client's text setting match the STOP list.
 *
 * Every client with one of their own numbers in CrmSmsOptOut (a number that
 * replied STOP) is marked do-not-text, the same way the CRM does when that
 * client is next edited. Contacts' numbers are left alone (they stay blocked
 * on their own). Nothing is ever turned back on.
 *
 *   npm run sms:sync-opt-outs            # dry run: counts only, writes nothing
 *   npm run sms:sync-opt-outs -- --apply # writes the changes
 *
 * It uses DATABASE_URL (from .env.local via the npm script). It prints counts
 * only, never a phone number or a name.
 */
async function main(): Promise<number> {
  const apply = process.argv.slice(2).includes("--apply");
  // Checked before the database client is loaded, so nothing else can fill it in.
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Nothing was done.");
    return 1;
  }
  const { PrismaClient } = await import("@prisma/client");
  const { syncClientOptOuts } = await import("../lib/crm/opt-out");
  const db = new PrismaClient();
  try {
    const r = await syncClientOptOuts(db, { apply });
    console.log(apply ? "Mode: apply (changes are written)" : "Mode: dry run (nothing is written; add --apply to write)");
    console.log(`Numbers on the STOP list: ${r.optedOutNumbers}`);
    console.log(`Clients with one of those numbers: ${r.clientsWithStop}`);
    console.log(`  already do-not-text: ${r.alreadyOff}`);
    console.log(`  ${apply ? "to turn off" : "would be turned off"}: ${r.toTurnOff}`);
    if (apply) console.log(`Clients changed: ${r.changed}`);
    return 0;
  } catch (err) {
    console.error(`Failed: ${err instanceof Error ? err.name : "error"}. Nothing more was done.`);
    return 1;
  } finally {
    await db.$disconnect();
  }
}

main().then((code) => process.exit(code));
