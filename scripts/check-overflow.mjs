#!/usr/bin/env node
/**
 * Sideways-scroll and console-error check.
 *
 *   node scripts/check-overflow.mjs <base URL> <path> [<path> ...]
 *   node scripts/check-overflow.mjs --preview-cookie <token> http://localhost:3301 / /quote /v2/kit
 *
 * Loads each path at 320, 390, 430, 768 and 1280 px wide and fails (exit 1) when
 *   - the page is wider than the screen (documentElement.scrollWidth > clientWidth), or
 *   - the browser console logged an error, or the page threw.
 * For a page that is too wide it prints the widest element sticking out, so
 * the fix starts in the right place.
 *
 * Options
 *   --preview-cookie <token>  send the ui_v2 preview cookie (pvs_ui_v2), to
 *                             check the new design. Mint one by pressing the
 *                             button on /admin/site/preview and copying the
 *                             cookie, or with createPreviewToken in lib/ui-v2.ts.
 *   --widths 320,768          check these widths instead.
 *   --report-only             print everything, always exit 0.
 *   --live-network            let the page reach other sites. By default every
 *                             request to another host (analytics, pixels,
 *                             review widgets) is answered with an empty reply,
 *                             and so are the /_vercel/ scripts that exist only
 *                             on the hosting platform. That keeps the check
 *                             the same on any machine, and a test run never
 *                             sends a page view to the real analytics.
 *
 * Playwright is installed globally on the build machines, not in
 * package.json, so it is loaded with require() to honour NODE_PATH.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const DEFAULT_WIDTHS = [320, 390, 430, 768, 1280];
const HEIGHT = 900;

function parseArgs(argv) {
  const out = { widths: DEFAULT_WIDTHS, cookie: null, reportOnly: false, liveNetwork: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--preview-cookie") out.cookie = argv[++i] ?? null;
    else if (a === "--widths") {
      out.widths = String(argv[++i] ?? "")
        .split(",")
        .map((n) => Number.parseInt(n, 10))
        .filter((n) => Number.isFinite(n) && n > 0);
    } else if (a === "--report-only") out.reportOnly = true;
    else if (a === "--live-network") out.liveNetwork = true;
    else out.rest.push(a);
  }
  return out;
}

/** Runs in the page. Returns the overflow, and the widest element causing it. */
function measure() {
  const doc = document.documentElement;
  const clientWidth = doc.clientWidth;
  const scrollWidth = doc.scrollWidth;
  if (scrollWidth <= clientWidth) return { clientWidth, scrollWidth, offender: null };

  const describe = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls =
      typeof el.className === "string" && el.className.trim()
        ? "." + el.className.trim().split(/\s+/).slice(0, 4).join(".")
        : "";
    return `${el.tagName.toLowerCase()}${id}${cls}`;
  };

  // The culprit is the element whose right edge reaches furthest, without
  // being cut off by a clipping parent and without lying beyond the page's
  // own width (things parked far off-screen inside a clipped strip do not
  // widen the page). On a tie, the innermost (narrowest) one.
  let worst = null;
  for (const el of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.position === "fixed") continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const over = box.right - clientWidth;
    if (over <= 0.5 || box.right > scrollWidth + 1) continue;
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === "visible") continue;
      if (p.getBoundingClientRect().right <= clientWidth + 0.5) {
        clipped = true;
        break;
      }
    }
    if (clipped) continue;
    if (!worst || box.right > worst.rightExact + 0.5 || (Math.abs(box.right - worst.rightExact) <= 0.5 && box.width < worst.width)) {
      worst = {
        rightExact: box.right,
        over: Math.round(over * 10) / 10,
        width: Math.round(box.width),
        left: Math.round(box.left),
        right: Math.round(box.right),
        element: describe(el),
        parent: el.parentElement ? describe(el.parentElement) : "",
        text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60),
      };
    }
  }
  return { clientWidth, scrollWidth, offender: worst };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [base, ...paths] = args.rest;
  if (!base || paths.length === 0 || args.widths.length === 0) {
    console.error("Usage: node scripts/check-overflow.mjs [--preview-cookie <token>] <base URL> <path> [<path> ...]");
    process.exit(2);
  }
  const origin = new URL(base);

  let chromium;
  try {
    ({ chromium } = require("playwright"));
  } catch {
    console.error("Playwright is not installed here. It is a global tool on the build machines (NODE_PATH).");
    process.exit(2);
  }

  const browser = await chromium.launch();
  let failures = 0;
  const rows = [];

  try {
    for (const path of paths) {
      for (const width of args.widths) {
        const context = await browser.newContext({ viewport: { width, height: HEIGHT } });
        if (args.cookie) {
          await context.addCookies([
            { name: "pvs_ui_v2", value: args.cookie, url: origin.origin, httpOnly: true },
            { name: "pvs_ui_v2_badge", value: "1", url: origin.origin },
          ]);
        }
        if (!args.liveNetwork) {
          await context.route(
            (u) => u.origin !== origin.origin || u.pathname.startsWith("/_vercel/"),
            (route) => {
              const type = route.request().resourceType();
              const contentType =
                type === "script" ? "application/javascript" : type === "stylesheet" ? "text/css" : "text/plain";
              return route.fulfill({
                status: 200,
                contentType,
                headers: { "access-control-allow-origin": "*" },
                body: "",
              });
            }
          );
        }
        const page = await context.newPage();
        const errors = [];
        page.on("console", (msg) => {
          if (msg.type() === "error") errors.push(msg.text());
        });
        page.on("pageerror", (err) => errors.push(`uncaught: ${err.message}`));

        const url = new URL(path, origin).toString();
        let status = 0;
        let result = { clientWidth: width, scrollWidth: width, offender: null };
        try {
          const response = await page.goto(url, { waitUntil: "load", timeout: 45_000 });
          status = response?.status() ?? 0;
          // Let fonts, hydration and late layout settle before measuring.
          await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
          await page.waitForTimeout(300);
          result = await page.evaluate(measure);
        } catch (err) {
          errors.push(`load failed: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
        }
        await context.close();

        const overflow = result.scrollWidth > result.clientWidth;
        const badStatus = status >= 400 || status === 0;
        const ok = !overflow && errors.length === 0 && !badStatus;
        if (!ok) failures++;
        rows.push({ path, width, ok });

        const head = `${ok ? "ok  " : "FAIL"} ${String(width).padStart(4)}px  ${path}`;
        if (ok) {
          console.log(head);
          continue;
        }
        console.log(head);
        if (badStatus) console.log(`       HTTP ${status}`);
        if (overflow) {
          console.log(`       page is ${result.scrollWidth}px wide on a ${result.clientWidth}px screen`);
          const o = result.offender;
          if (o) {
            console.log(`       widest offender: ${o.element} (${o.width}px wide, sticks out ${o.over}px, left ${o.left}, right ${o.right})`);
            if (o.parent) console.log(`       inside: ${o.parent}`);
            if (o.text) console.log(`       text: "${o.text}"`);
          } else {
            console.log("       no single element found sticking out (check margins, transforms or fixed parts)");
          }
        }
        for (const e of errors.slice(0, 5)) console.log(`       console error: ${e.slice(0, 300)}`);
        if (errors.length > 5) console.log(`       and ${errors.length - 5} more console errors`);
      }
    }
  } finally {
    await browser.close();
  }

  const total = rows.length;
  console.log(`\n${total - failures} of ${total} checks passed (${paths.length} pages, widths ${args.widths.join(", ")}).`);
  if (failures > 0 && !args.reportOnly) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
