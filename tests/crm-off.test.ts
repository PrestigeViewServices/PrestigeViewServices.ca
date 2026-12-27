import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { ADMIN_NAV, activeAdminItem, adminBreadcrumb, menuGroups } from "../components/admin/sidebar";
import { notificationHref } from "../lib/admin-notifications";
import { crmApiOff } from "../lib/crm/access";
import { CRM_ENABLED, CRM_OFF_MESSAGE, crmOn, isCrmPath } from "../lib/crm/enabled";

/**
 * The CRM is switched off (lib/crm/enabled.ts), as the owner asked. These
 * tests hold what "off" means: nobody sees it, and it does nothing on its own.
 * If the CRM is ever switched back on, this file is the list of what changes.
 * The parts that need a database are in crm-off.db.test.ts.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, out);
    else if (/\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
}
const source = [...walk("app"), ...walk("components"), ...walk("lib")];

test("the switch is off, and only tests can force it", () => {
  assert.equal(CRM_ENABLED, false);
  assert.equal(crmOn(), false);
  const callers = source.filter((f) => f !== "lib/crm/enabled.ts" && read(f).includes("setCrmForTests"));
  assert.deepEqual(callers, []);
});

test("menu: no CRM page or category, nothing empty, and the three older tools are plain pages again", () => {
  const items = [...ADMIN_NAV.pinned, ...ADMIN_NAV.groups.flatMap((g) => g.items)];
  assert.deepEqual(items.filter((i) => isCrmPath(i.href) || /\bCRM\b/.test(i.label)), []);
  assert.ok(!ADMIN_NAV.groups.some((g) => g.id === "crm" || /\bCRM\b/.test(g.title)));
  assert.ok(ADMIN_NAV.groups.every((g) => g.items.length > 0));
  for (const href of ["/admin/dispatch", "/admin/pipeline", "/admin/accounts"]) {
    const item = items.find((i) => i.href === href);
    assert.ok(item, `${href} is in the menu`);
    assert.ok(!item.old, `${href} is not marked old: nothing replaces it now`);
  }
  // Everything that is not the CRM is still there, in the same order.
  const on = menuGroups(true).flatMap((g) => g.items.map((i) => i.href));
  assert.deepEqual(ADMIN_NAV.groups.flatMap((g) => g.items.map((i) => i.href)), on.filter((h) => !h.startsWith("/admin/crm")));
  // The breadcrumb never names a CRM page.
  assert.equal(activeAdminItem("/admin/crm/clients/abc"), undefined);
  assert.deepEqual(adminBreadcrumb("/admin/crm"), { group: undefined, item: undefined });
});

test("every /admin/crm page sits under the one layout that sends a signed-in person to the Command Center", () => {
  const layout = read("app/admin/crm/layout.tsx");
  assert.match(layout, /const session = await getSession\(\);\s+if \(!session\) return children;\s+if \(!crmOn\(\)\) redirect\("\/admin"\);/);
  const pages = walk("app/admin").filter((f) => f.endsWith("page.tsx") && read(f).includes("requireCrm("));
  assert.ok(pages.length >= 30, `${pages.length} CRM pages found`);
  for (const p of pages) {
    assert.ok(p.startsWith("app/admin/crm/"), `${p} is a CRM page outside /admin/crm, so the redirect misses it`);
    // And if a page runs before the redirect, its own first line refuses before reading anything.
    assert.match(read(p), /await requireCrm\(/);
  }
  assert.deepEqual(walk("app/admin/crm").filter((f) => f.endsWith("page.tsx") && !pages.includes(f)), []);
  const access = read("lib/crm/access.ts");
  assert.match(access, /if \(!actor\) throw new Error\("Not authenticated"\);\s+if \(!crmOn\(\)\) throw new Error\(CRM_OFF_MESSAGE\);/);
});

test("every /api/admin/crm route answers 410 with a plain message", async () => {
  const off = crmApiOff();
  assert.equal(off?.status, 410);
  assert.deepEqual(await off?.json(), { error: CRM_OFF_MESSAGE });
  const routes = walk("app/api/admin/crm");
  assert.equal(routes.length, 4);
  for (const r of routes) {
    const src = read(r);
    const handlers = src.match(/export async function (GET|POST|PUT|PATCH|DELETE)\(/g) ?? [];
    const gates = src.match(/if \(!actor\) return [^\n]+\n\s+const off = crmApiOff\(\);\n\s+if \(off\) return off;/g) ?? [];
    assert.ok(handlers.length > 0);
    assert.equal(gates.length, handlers.length, `${r}: every handler refuses right after the sign-in check`);
  }
});

test("no link into the CRM is left outside it unless the file asks the switch first", () => {
  const inside = (f: string) => /^(app\/admin\/crm|components\/admin\/crm|app\/api\/admin\/crm)\//.test(f) || f === "lib/crm/enabled.ts";
  // Links in lib/crm that only the CRM's own screens show, or that only a step the cron skips can write.
  const unreachable = new Set(["lib/crm/client-work.ts", "lib/crm/invoices.ts", "lib/crm/qbo.ts"]);
  const linked = source.filter((f) => {
    const code = read(f).split("\n").filter((l) => !/^\s*(import|\*|\/\/|\/\*)/.test(l)).join("\n");
    return !inside(f) && !unreachable.has(f) && /\/admin(\$\{[^\n]*?)?\/crm/.test(code);
  });
  assert.ok(linked.length > 0);
  for (const f of linked) assert.match(read(f), /crmOn\(\)/, `${f} links to a CRM page without asking whether the CRM is on`);
});

test("an old notification that points at a CRM page opens the feed instead, everywhere it is shown", () => {
  assert.equal(notificationHref({ kind: "system", href: "/admin/crm/invoices/abc" }), "/admin/notifications");
  assert.equal(notificationHref({ kind: "system", href: "https://www.prestigeviewservices.ca/admin/crm" }), "/admin/notifications");
  assert.equal(notificationHref({ kind: "lead", href: "/admin/leads?q=1" }), "/admin/leads?q=1");
  assert.equal(notificationHref({ kind: "lead", href: null }), "/admin/leads");
  // The Command Center and the feed are the two places that list them. Neither reads the saved link directly.
  for (const f of source.filter((x) => /adminNotification\.findMany/.test(read(x)))) {
    assert.match(read(f), /notificationHref\(n\)/, f);
    assert.doesNotMatch(read(f), /href=\{n\.href/, f);
  }
});

test("nothing is queued and nothing is delivered, and waiting messages are left alone", async () => {
  const { deliverDue, queueMessage } = await import("../lib/crm/messaging");
  // A database that fails the test if anything touches it.
  const untouched = new Proxy({}, { get: (_t, k) => { throw new Error(`touched db.${String(k)}`); } }) as PrismaClient;
  const senders = { email: async () => { throw new Error("sent an email"); }, sms: async () => { throw new Error("sent a text"); } };
  assert.deepEqual(await queueMessage(untouched, { channel: "sms", to: "613-555-0100", body: "x", kind: "visit_reminder", dedupeKey: "k" }), { id: "", created: false });
  assert.deepEqual(await deliverDue(untouched, { senders }), { sent: 0, test: 0, skipped: 0, failed: 0, waiting: 0 });
});

test("PVS Dispatch and QuickBooks: no call is made, even fully set up", async () => {
  const { callBridge } = await import("../lib/dispatch-bridge");
  const { runDispatchSync, syncVisitsToDispatch } = await import("../lib/crm/dispatch-tasks");
  const { syncQbo } = await import("../lib/crm/qbo");
  const cfg = { url: "https://dispatch.example", key: "k", secret: "s".repeat(40) };
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response("{}"); };
  const untouched = new Proxy({}, { get: (_t, k) => { throw new Error(`touched db.${String(k)}`); } }) as PrismaClient;
  assert.equal((await callBridge(cfg, { action: "status" }, { fetchImpl })).ok, false);
  assert.deepEqual(await runDispatchSync(untouched, { cfg, fetchImpl }), { on: false });
  assert.deepEqual(await syncVisitsToDispatch(untouched, ["v1"], { cfg, fetchImpl }), { sent: 0, closed: 0, failed: 0, skipped: 1 });
  assert.equal((await syncQbo(untouched, { force: true, fetcher: fetchImpl as unknown as typeof fetch })).on, false);
  assert.equal(calls, 0);
});

test("the pages and tables are still here, so the CRM can come back", () => {
  for (const p of ["app/admin/crm/page.tsx", "app/admin/crm/clients/page.tsx", "lib/crm/invoices.ts", "docs/decisions/crm-removal.md"]) assert.ok(existsSync(join(process.cwd(), p)), p);
  for (const m of ["CrmQuote", "CrmJob", "CrmVisit", "CrmInvoice", "CrmPayment", "CrmOutbox", "CrmSmsOptOut"]) assert.match(read("prisma/schema.prisma"), new RegExp(`^model ${m} \\{`, "m"));
  assert.ok(menuGroups(true).some((g) => g.id === "crm"));
});
