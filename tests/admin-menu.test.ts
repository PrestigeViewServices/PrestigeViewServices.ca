import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_NAV, DISPATCH_URL, activeAdminItem, adminBreadcrumb, menuGroups } from "../components/admin/sidebar";

const everything = [...ADMIN_NAV.pinned, ...ADMIN_NAV.groups.flatMap((g) => g.items)];
// Pages of this site. The one link out (PVS Dispatch) is checked on its own below.
const all = everything.filter((i) => !i.external);

test("admin menu: every page is listed once and points at a page that exists", () => {
  const hrefs = all.map((i) => i.href);
  assert.equal(new Set(hrefs).size, hrefs.length, "a page is in the menu twice");
  for (const href of hrefs) {
    assert.ok(existsSync(join(process.cwd(), "app", ...href.split("/").filter(Boolean), "page.tsx")), `${href} has no page`);
  }
  // Regrouping must not lose a page: the menu had 50 before it was grouped. Tasks made it 51.
  // The job schedule moved to the PVS Dispatch app (Schedule and To-do), so it left the menu: 50.
  // Scout (the snow event advisor) joined Operations: 51.
  // The CRM was switched off (lib/crm/enabled.ts) and its 16 pages left the menu: 35.
  assert.equal(hrefs.length, 35);
});

test("admin menu: the job schedule left the menu for PVS Dispatch, and its old address still opens", () => {
  assert.ok(!all.some((i) => i.href === "/admin/crm/schedule"), "the job schedule is in the PVS Dispatch app now");
  assert.ok(existsSync(join(process.cwd(), "app", "admin", "crm", "schedule", "page.tsx")), "old links to the schedule keep working");
});

test("admin menu: categories are few, named once, and none is empty", () => {
  const titles = ADMIN_NAV.groups.map((g) => g.title);
  assert.deepEqual(titles, ["Operations", "Accounts & Sales", "Logs & Reporting", "Management", "Prestige Club", "Website & Marketing"]);
  assert.equal(new Set(ADMIN_NAV.groups.map((g) => g.id)).size, titles.length);
  for (const g of ADMIN_NAV.groups) assert.ok(g.items.length >= 2 && g.items.length <= 10, `${g.title} has ${g.items.length} pages`);
});

test("admin menu: the three older tools are marked to leave the menu only while the CRM replaces them", () => {
  assert.deepEqual(all.filter((i) => i.old), [], "the CRM is off, so nothing replaces them");
  assert.deepEqual(menuGroups(true).flatMap((g) => g.items).filter((i) => i.old).map((i) => i.href).sort(), ["/admin/accounts", "/admin/dispatch", "/admin/pipeline"]);
});

test("admin menu: the current page is found by its longest matching address", () => {
  assert.equal(activeAdminItem("/admin")?.label, "Command Center");
  assert.equal(activeAdminItem("/admin/game-plan/team/abc123")?.label, "Crew Team");
  assert.equal(activeAdminItem("/admin/leads/new")?.label, "New Lead");
  assert.equal(activeAdminItem("/admin/club/tickets")?.label, "Club Requests");
  assert.deepEqual(adminBreadcrumb("/admin/traffic").group, "Logs & Reporting");
  assert.equal(adminBreadcrumb("/admin/notifications").group, undefined);
  // An older tool is still recognised when opened by its address.
  assert.equal(adminBreadcrumb("/admin/pipeline").item?.label, "Job Pipeline");
});

test("admin menu: PVS Dispatch is the only link out, pinned on top", () => {
  const out = everything.filter((i) => i.external);
  assert.deepEqual(out.map((i) => [i.label, i.href]), [["PVS Dispatch", DISPATCH_URL]]);
  assert.ok(DISPATCH_URL.startsWith("https://"));
  // The app's own address: the only place it can show these pages inside itself.
  assert.equal(DISPATCH_URL, "https://app.prestigeviewservices.ca");
  assert.ok(ADMIN_NAV.pinned.some((i) => i.external), "the Dispatch link is pinned");
  // A link out never claims to be the current page.
  assert.equal(activeAdminItem("/admin")?.label, "Command Center");
});
