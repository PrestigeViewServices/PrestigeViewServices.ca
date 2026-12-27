import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** The site must build without asking Google for its fonts. */

const ROOT = process.cwd();

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(?:tsx?|css)$/.test(entry.name) ? [full] : [];
  });
}

test("no page or component fetches a font from Google", () => {
  const files = ["app", "components", "lib", "styles"].flatMap((dir) => sources(path.join(ROOT, dir)));
  assert.ok(files.length > 100, "the walk is not reaching the source files");
  const hits = files
    .filter((file) => /next\/font\/google|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(readFileSync(file, "utf8")))
    .map((file) => path.relative(ROOT, file));
  assert.deepEqual(hits, []);
});

test("every font file the layout names is here and is a woff2 file", () => {
  const layout = readFileSync(path.join(ROOT, "app/layout.tsx"), "utf8");
  const names = [...layout.matchAll(/\.\/fonts\/([\w-]+\.woff2)/g)].map((match) => match[1]);
  assert.equal(names.length, 6);
  for (const name of names) {
    const file = path.join(ROOT, "app/fonts", name);
    assert.ok(existsSync(file), `${name} is missing`);
    assert.equal(readFileSync(file).subarray(0, 4).toString("latin1"), "wOF2", name);
  }
});
