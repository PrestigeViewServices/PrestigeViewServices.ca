import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Vercel reads .vercelignore without regard to capitals, and a folder name
 * with no leading slash matches at any depth. So "Photos/" also drops
 * lib/photos and components/photos, and the build fails on Vercel only.
 */

const ROOT = process.cwd();
const SOURCE_DIRS = ["app", "components", "lib", "prisma", "public", "scripts", "styles", "tokens"];

function folderNames(dir: string, out = new Map<string, string>()): Map<string, string> {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    out.set(entry.name.toLowerCase(), path.relative(ROOT, full));
    folderNames(full, out);
  }
  return out;
}

test(".vercelignore does not drop a folder the build needs", () => {
  const names = new Map<string, string>();
  for (const dir of SOURCE_DIRS) {
    if (existsSync(path.join(ROOT, dir))) names.set(dir, dir);
    folderNames(path.join(ROOT, dir), names);
  }
  assert.ok(names.has("photos"), "the walk is not reaching the source folders");
  const patterns = readFileSync(path.join(ROOT, ".vercelignore"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const dropped: string[] = [];
  for (const pattern of patterns) {
    const anchored = pattern.startsWith("/");
    const name = pattern.replace(/^\//, "").replace(/\/$/, "").toLowerCase();
    const hit = anchored ? SOURCE_DIRS.find((dir) => dir === name) : names.get(name);
    if (hit) dropped.push(`${pattern} drops ${hit}`);
  }
  assert.deepEqual(dropped, []);
});
