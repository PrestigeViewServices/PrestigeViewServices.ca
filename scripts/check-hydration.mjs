#!/usr/bin/env node
/**
 * Does React take over the page cleanly, load after load?
 *
 *   npm run build && npx next start -p 3301
 *   node scripts/check-hydration.mjs [--loads 300] [--preview-cookie <token>] http://localhost:3301 / /about /service-areas/petawawa
 *
 * Some faults only show when two scripts arrive in an unlucky order, so one
 * load proves nothing. This opens the paths again and again, four at a time,
 * and fails (exit 1) when a page threw or React could not match it to its
 * HTML (errors 418 to 425). The fault it was written for failed about 1 load
 * in 20: components/page-slot.tsx. Holding one script back does not show it.
 *
 * Use a production build: the development server hides the fault. Only the
 * address given is contacted. Playwright is installed globally on the build
 * machines, not in package.json, so it is loaded with require().
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const args = process.argv.slice(2);
let loads = 300;
let cookie = null;
while (args[0]?.startsWith("--")) {
  const [flag, value] = args.splice(0, 2);
  if (flag === "--loads") loads = Number(value);
  else if (flag === "--preview-cookie") cookie = value;
  else args.length = 0;
}
const [base, ...paths] = args;
if (!base || !paths.length || !(loads > 0)) {
  console.error("usage: node scripts/check-hydration.mjs [--loads 300] [--preview-cookie <token>] <base URL> <path> [<path> ...]");
  process.exit(2);
}

const browser = await chromium.launch();
const bad = [];
let done = 0;
await Promise.all([320, 390, 768, 1280].map(async (width) => {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  if (cookie) await context.addCookies([{ name: "pvs_ui_v2", value: cookie, url: base }]);
  await context.route("**/*", (route) => (new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort()));
  const page = await context.newPage();
  let path = "";
  page.on("pageerror", (e) => bad.push(`${width} px  ${path}  ${e.message.slice(0, 120)}`));
  while (done < loads) {
    path = paths[done++ % paths.length];
    await page.goto(base + path, { waitUntil: "load" });
    await page.waitForTimeout(100);
  }
}));
await browser.close();

for (const line of bad) console.log(line);
console.log(`${done} loads, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
