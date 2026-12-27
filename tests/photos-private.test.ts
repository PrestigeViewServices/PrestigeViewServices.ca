import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  PRIVATE_PHOTOS,
  PRIVATE_PHOTO_PATHS,
  PRIVATE_PHOTO_REASONS,
} from "../lib/photos-private";

/**
 * Photos that show a house number, a plate, customer stops or a client's
 * sign must not be on the public site. This file is the gate:
 *
 * 1. none of them is under public/ (so no public URL serves it),
 * 2. no file in app/, components/ or lib/ names one,
 * 3. no content list builds one of the names at run time (a list written
 *    as "job-01 to job-14" names files that no search for the name finds),
 * 4. every photo a content list points at is really on disk, so taking a
 *    photo away can never leave a broken picture behind.
 */

const ROOT = process.cwd();
const PUBLIC = path.join(ROOT, "public");
const PRIVATE = path.join(ROOT, "private-photos");
const LIST_FILE = path.join(ROOT, "lib", "photos-private.ts");
const SOURCE_DIRS = ["app", "components", "lib"];
const IMAGE_PATH = /^\/images\/[^\s"'`?#]+\.(?:jpe?g|png|webp|avif|gif|svg)$/i;

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Every string reachable from a module's exports, whatever the shape. */
function collectStrings(value: unknown, out: Set<string>, seen: WeakSet<object>): void {
  if (typeof value === "string") {
    out.add(value);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  // React elements and components carry no photo paths worth walking.
  if ("$$typeof" in (value as Record<string, unknown>)) return;
  if (value instanceof Map || value instanceof Set) {
    for (const item of value.values()) collectStrings(item, out, seen);
    return;
  }
  for (const item of Object.values(value as Record<string, unknown>)) {
    collectStrings(item, out, seen);
  }
}

async function contentStrings(): Promise<Map<string, Set<string>>> {
  const dir = path.join(ROOT, "lib", "content");
  const byFile = new Map<string, Set<string>>();
  for (const file of walk(dir).filter((f) => /\.tsx?$/.test(f)).sort()) {
    const mod: unknown = await import(pathToFileURL(file).href);
    const strings = new Set<string>();
    collectStrings(mod, strings, new WeakSet());
    byFile.set(path.relative(ROOT, file), strings);
  }
  return byFile;
}

test("the private photo list is well formed", () => {
  assert.ok(PRIVATE_PHOTO_PATHS.length > 0);
  assert.equal(new Set(PRIVATE_PHOTO_PATHS).size, PRIVATE_PHOTO_PATHS.length, "a photo is listed twice");
  for (const [reason, list] of Object.entries(PRIVATE_PHOTOS)) {
    assert.ok(reason in PRIVATE_PHOTO_REASONS, `no explanation for ${reason}`);
    assert.deepEqual([...list], [...list].sort(), `${reason} is not sorted`);
    for (const src of list) assert.match(src, IMAGE_PATH, src);
  }
  // File names must be enough to tell a blocked photo from an allowed one.
  const names = PRIVATE_PHOTO_PATHS.map((src) => path.basename(src));
  assert.equal(new Set(names).size, names.length, "two private photos share a file name");
});

test("no private photo is under public/, so none has a public address", () => {
  for (const src of PRIVATE_PHOTO_PATHS) {
    assert.ok(!existsSync(path.join(PUBLIC, src)), `${src} is under public/ again`);
  }
  // The same file name anywhere else under public/ would be the same photo.
  const blockedNames = new Set(PRIVATE_PHOTO_PATHS.map((src) => path.basename(src)));
  const strays = walk(PUBLIC)
    .filter((file) => blockedNames.has(path.basename(file)))
    .map((file) => path.relative(ROOT, file));
  assert.deepEqual(strays, [], "a private photo's file name is back under public/");
});

test("every private photo is kept in private-photos/, where the README explains it", () => {
  assert.ok(existsSync(path.join(PRIVATE, "README.md")), "private-photos/README.md is missing");
  for (const src of PRIVATE_PHOTO_PATHS) {
    assert.ok(existsSync(path.join(PRIVATE, src)), `${src} is not in private-photos/`);
  }
  const kept = walk(PRIVATE)
    .filter((file) => path.basename(file) !== "README.md")
    .map((file) => "/" + path.relative(PRIVATE, file).split(path.sep).join("/"))
    .sort();
  assert.deepEqual(kept, [...PRIVATE_PHOTO_PATHS].sort(), "private-photos/ and the list do not match");
});

test("no file in app/, components/ or lib/ names a private photo", () => {
  const blockedNames = PRIVATE_PHOTO_PATHS.map((src) => path.basename(src));
  const hits: string[] = [];
  for (const dir of SOURCE_DIRS) {
    for (const file of walk(path.join(ROOT, dir))) {
      if (file === LIST_FILE) continue;
      if (!/\.(?:tsx?|jsx?|mjs|cjs|json|mdx?|css|html|txt|ya?ml)$/i.test(file)) continue;
      const text = readFileSync(file, "utf8");
      for (const name of blockedNames) {
        if (text.includes(name)) hits.push(`${path.relative(ROOT, file)} names ${name}`);
      }
    }
  }
  assert.deepEqual(hits, []);
});

test("no content list builds the name of a private photo at run time", async () => {
  const blocked = new Set(PRIVATE_PHOTO_PATHS);
  const hits: string[] = [];
  for (const [file, strings] of await contentStrings()) {
    for (const value of strings) {
      if (blocked.has(value)) hits.push(`${file} produces ${value}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("every photo a content list points at is on disk under public/", async () => {
  const missing: string[] = [];
  let checked = 0;
  for (const [file, strings] of await contentStrings()) {
    for (const value of strings) {
      if (!IMAGE_PATH.test(value)) continue;
      checked += 1;
      if (!existsSync(path.join(PUBLIC, value))) missing.push(`${file} points at ${value}`);
    }
  }
  assert.ok(checked > 100, `only ${checked} photo paths were found: the walk is not reaching the lists`);
  assert.deepEqual(missing, []);
});

test("photo paths written straight into pages and components are on disk too", () => {
  const missing: string[] = [];
  // Job, crew and fleet photos only. Logos are optional and fall back to text.
  const literal =
    /["'`](\/images\/(?:gallery|crew|fleet|beforeafter|careers)\/[^\s"'`?#$]+\.(?:jpe?g|png|webp|avif|gif|svg))["'`]/gi;
  for (const dir of ["app", "components"]) {
    for (const file of walk(path.join(ROOT, dir))) {
      if (!/\.tsx?$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(literal)) {
        if (!existsSync(path.join(PUBLIC, match[1]))) {
          missing.push(`${path.relative(ROOT, file)} points at ${match[1]}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});
