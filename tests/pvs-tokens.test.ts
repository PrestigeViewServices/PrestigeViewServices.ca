import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderTokensCss, tokenCssVars, tokenMs, type PvsTokens } from "../lib/pvs-tokens";

/**
 * One token set for the website and the My PVS app.
 *
 * tokens/pvs-tokens.json must be byte-identical in both repositories. Each
 * repository holds this same hash, so a change made in only one of them
 * fails a test there. To change a token: edit the file in BOTH repositories,
 * update this constant in both, and run `npx tsx scripts/gen-pvs-tokens.ts`.
 */
const TOKENS_SHA256 = "379abf16649b5a8eb5721943904d61b514a1905403d17241db80552b0e111bc1";

const ROOT = process.cwd();
const raw = readFileSync(join(ROOT, "tokens/pvs-tokens.json"));
const tokens = JSON.parse(raw.toString("utf8")) as PvsTokens;
const tokensCss = readFileSync(join(ROOT, "styles/pvs-tokens.css"), "utf8");
const v2Css = readFileSync(join(ROOT, "styles/pvs-v2.css"), "utf8");
const globalsCss = readFileSync(join(ROOT, "app/globals.css"), "utf8");

/** `--name: value;` pairs declared in a stylesheet. */
function declaredVars(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.matchAll(/^\s*(--[a-z0-9-]+):\s*(.+);\s*$/gm)) out.set(m[1], m[2]);
  return out;
}

test("the token file is the shared one, byte for byte", () => {
  assert.equal(createHash("sha256").update(raw).digest("hex"), TOKENS_SHA256);
});

test("every token is in the stylesheet with the same value", () => {
  const declared = declaredVars(tokensCss);
  const expected = tokenCssVars(tokens);
  assert.ok(expected.length > 40, "the token file should not be near empty");
  for (const [name, value] of expected) {
    assert.equal(declared.get(name), value, `${name} is missing or has another value`);
  }
  assert.equal(declared.size, expected.length, "the stylesheet has a variable the token file does not");
});

test("the stylesheet is exactly what the generator writes", () => {
  assert.equal(tokensCss, renderTokensCss(tokens));
});

test("the names both products rely on exist", () => {
  const declared = declaredVars(tokensCss);
  const want: Record<string, string> = {
    "--pvs-navy-950": "#070B14",
    "--pvs-navy-900": "#0D1424",
    "--pvs-navy-700": "#1E2A44",
    "--pvs-sun": "#FFC317",
    "--pvs-sky": "#38B6FF",
    "--pvs-grass": "#00BF63",
    "--pvs-space-4": "16px",
    "--pvs-size-touch": "48px",
    "--pvs-dur-feedback": "120ms",
    "--pvs-dur-panel": "240ms",
    "--pvs-dur-undo-window": "6000ms",
    "--pvs-dur-hold-to-delete": "900ms",
    "--pvs-ease-out": "cubic-bezier(0.2, 0, 0, 1)",
  };
  for (const [name, value] of Object.entries(want)) assert.equal(declared.get(name), value, name);
});

test("motion tokens stay inside the house limits", () => {
  const m = tokens.motion;
  assert.ok(tokenMs(m.feedback) >= 100 && tokenMs(m.feedbackMax) <= 160);
  assert.ok(tokenMs(m.panel) >= 200 && tokenMs(m.panelMax) <= 280);
  assert.equal(tokenMs(m.undoWindow), 6000);
  assert.equal(tokenMs(m.holdToDelete), 900);
});

test("the token stylesheet only declares --pvs- variables on :root", () => {
  const withoutComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  assert.match(withoutComments, /^:root \{[^{}]*\}$/);
  const body = withoutComments.slice(withoutComments.indexOf("{") + 1, -1);
  for (const line of body.split("\n").map((l) => l.trim()).filter(Boolean)) {
    assert.match(line, /^--pvs-[a-z0-9-]+: .+;$/, `not a --pvs- variable: ${line}`);
  }
});

/**
 * ui_v2 off must look exactly as before. The only way the new stylesheet can
 * reach an old page is a rule that is not scoped, so no such rule may exist.
 */
test("every rule of the new design is scoped to [data-ui=\"v2\"]", () => {
  const css = v2Css.replace(/\/\*[\s\S]*?\*\//g, "");
  // Selectors are whatever sits before a "{" that is not an at-rule or a keyframe step.
  const selectors: string[] = [];
  let depthInKeyframes = 0;
  for (const m of css.matchAll(/([^{}]+)\{|\}/g)) {
    if (m[0] === "}") {
      if (depthInKeyframes > 0) depthInKeyframes--;
      continue;
    }
    const head = m[1].trim();
    if (depthInKeyframes > 0) {
      depthInKeyframes++;
      continue;
    }
    if (head.startsWith("@keyframes")) {
      assert.match(head, /^@keyframes pvs-[a-z-]+$/, "keyframes must be named pvs-*");
      depthInKeyframes = 1;
      continue;
    }
    if (head.startsWith("@media")) continue;
    assert.ok(!head.startsWith("@"), `unexpected at-rule: ${head}`);
    selectors.push(...head.split(",").map((s) => s.trim()));
  }
  assert.ok(selectors.length > 5);
  for (const selector of selectors) {
    assert.ok(selector.startsWith('[data-ui="v2"]'), `not scoped to the new design: ${selector}`);
  }
});

test("globals.css loads both stylesheets and nothing else new", () => {
  assert.match(globalsCss, /@import "\.\.\/styles\/pvs-tokens\.css";/);
  assert.match(globalsCss, /@import "\.\.\/styles\/pvs-v2\.css";/);
  // Outside the two imports, the old design never mentions the new one.
  const rest = globalsCss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import [^;]+;/g, "");
  assert.ok(!rest.includes("pvs-"), "globals.css must not use ui_v2 names in its own rules");
  assert.ok(!rest.includes("data-ui"), "globals.css must not carry ui_v2 rules");
});
