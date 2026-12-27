import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { services } from "../lib/content/services";
import {
  DUPLICATES,
  NOT_USED,
  PAIRS,
  PHOTOS,
  PHOTO_SERVICES,
  getPhoto,
  pairPhotos,
  pairsForService,
  photosForService,
  wipePairForService,
} from "../lib/photos/manifest";
import { PRIVATE_PHOTO_PATHS } from "../lib/photos-private";
import { quoteClickEvent, quoteHref } from "../lib/photos/quote";

const PUBLIC = path.join(process.cwd(), "public");
const AUDITED_FOLDERS = ["beforeafter", "careers", "crew", "fleet", "gallery"];

const PRIVATE = path.join(process.cwd(), "private-photos");

function scan(root: string): string[] {
  return AUDITED_FOLDERS.flatMap((f) => {
    const dir = path.join(root, "images", f);
    return existsSync(dir) ? walk(dir) : [];
  }).map((full) => "/" + path.relative(root, full).split(path.sep).join("/"));
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(jpe?g|png|webp|avif)$/i.test(name) ? [full] : [];
  });
}

test("every photo on disk is in exactly one list: shown, private, not used or a duplicate", () => {
  const inPublic = scan(PUBLIC);
  const inPrivate = scan(PRIVATE);
  const onDisk = [...inPublic, ...inPrivate];
  const lists = [PHOTOS.map((p) => p.src), PRIVATE_PHOTO_PATHS, NOT_USED, Object.keys(DUPLICATES)];
  const seen = new Map<string, number>();
  for (const list of lists) for (const src of list) seen.set(src, (seen.get(src) ?? 0) + 1);
  assert.deepEqual(
    onDisk.filter((src) => !seen.has(src)),
    [],
    "a photo on disk is in no list: look at it, then add it to lib/photos/manifest.ts or lib/photos-private.ts"
  );
  assert.deepEqual([...seen].filter(([, n]) => n > 1).map(([src]) => src), [], "a photo is in two lists");
  assert.deepEqual([...seen.keys()].filter((src) => !onDisk.includes(src)), [], "a list names a file that is not on disk");
  assert.deepEqual([...inPrivate].sort(), [...PRIVATE_PHOTO_PATHS].sort(), "private-photos/ and the private list differ");
});

test("nothing on the private list is in PHOTOS, in a pair, or behind a duplicate", () => {
  // Compared by file name as well, so a copy in another folder counts too.
  const names = new Set(PRIVATE_PHOTO_PATHS.map((src) => path.basename(src)));
  const isPrivate = (src: string) => PRIVATE_PHOTO_PATHS.includes(src) || names.has(path.basename(src));
  assert.deepEqual(PHOTOS.filter((p) => isPrivate(p.src)).map((p) => p.src), []);
  for (const pair of PAIRS) {
    const { before, after } = pairPhotos(pair);
    assert.ok(!isPrivate(before.src) && !isPrivate(after.src), pair.id);
  }
  for (const [src, target] of Object.entries(DUPLICATES)) {
    assert.ok(!isPrivate(src), src);
    assert.ok(getPhoto(target), `duplicate points at ${target}`);
  }
});

test("photo ids are unique, alt text is real, sizes match the files", async () => {
  const ids = new Set<string>();
  for (const p of PHOTOS) {
    assert.ok(/^[a-z0-9][a-z0-9-]*$/.test(p.id), p.id);
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    assert.ok(p.alt.length >= 15 && p.alt.length <= 140, `alt length: ${p.id}`);
    assert.ok(!/[\u2013\u2014]/.test(p.alt), `long dash in alt: ${p.id}`);
    assert.ok(!/\b(image|photo|picture) of\b/i.test(p.alt), `alt should not say "photo of": ${p.id}`);
    const file = path.join(PUBLIC, p.src);
    assert.ok(existsSync(file), p.src);
    const meta = await sharp(file).metadata();
    const rotated = (meta.orientation ?? 1) >= 5;
    assert.equal(p.width, rotated ? meta.height : meta.width, `width of ${p.id}`);
    assert.equal(p.height, rotated ? meta.width : meta.height, `height of ${p.id}`);
  }
});

test("services are real service slugs, and every service with photos has a filter", () => {
  const real = new Set(services.map((s) => s.slug));
  for (const p of PHOTOS) if (p.service) assert.ok(real.has(p.service), `${p.id}: ${p.service}`);
  for (const s of PHOTO_SERVICES) {
    assert.ok(real.has(s.slug), s.slug);
    assert.ok(photosForService(s.slug).length > 0, `${s.slug} has a filter but no photos`);
  }
  const withPhotos = new Set(PHOTOS.map((p) => p.service).filter(Boolean));
  assert.deepEqual([...withPhotos].sort(), PHOTO_SERVICES.map((s) => s.slug).sort());
});

test("a pair is one before and one after, each used once, and says how it may be shown", () => {
  const used = new Set<string>();
  for (const pair of PAIRS) {
    const { before, after } = pairPhotos(pair);
    assert.equal(before.kind, "before", pair.id);
    assert.equal(after.kind, "after", pair.id);
    assert.equal(before.pairId, pair.id);
    assert.equal(after.pairId, pair.id);
    assert.ok(!used.has(before.id) && !used.has(after.id), `${pair.id} reuses a photo`);
    used.add(before.id).add(after.id);
    assert.ok(pair.services.length >= 1);
    assert.ok(pair.services.includes(before.service!) && pair.services.includes(after.service!));
    assert.ok(pair.caption.length > 10 && !/[\u2013\u2014]/.test(pair.caption));
    if (pair.beforeCrop) {
      const c = pair.beforeCrop;
      assert.equal(pair.registration, "close");
      assert.ok(c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w <= 1 && c.y + c.h <= 1);
      // The cropped before must have the after's shape, or the wipe would stretch it.
      const cropShape = (before.width * c.w) / (before.height * c.h);
      assert.ok(Math.abs(cropShape - after.width / after.height) < 0.02, `${pair.id} crop shape`);
    }
  }
  // Every photo that claims a pair is in one.
  for (const p of PHOTOS) if (p.pairId) assert.ok(used.has(p.id), `${p.id} names a pair it is not in`);
});

test("a wipe is only offered where a true, closely framed pair exists", () => {
  assert.equal(wipePairForService("house-washing")?.id, "window-siding-wash");
  assert.equal(wipePairForService("window-cleaning")?.id, "window-siding-wash");
  // No usable real pair: the snow reveal must not ship on a public page.
  assert.equal(wipePairForService("snow-removal"), null);
  assert.equal(pairsForService("snow-removal").length, 0);
  assert.equal(pairsForService("landscaping-services").length, 0);
  assert.equal(pairsForService("gutter-cleaning").length, 2);
  assert.ok(pairsForService("gutter-cleaning").every((p) => p.registration === "loose"));
});

test("photosForService puts pair halves first, then afters", () => {
  const gutters = photosForService("gutter-cleaning");
  const firstLoose = gutters.findIndex((p) => !p.pairId);
  assert.equal(firstLoose, 4);
  assert.ok(gutters.slice(0, 4).every((p) => p.pairId));
  const rest = gutters.slice(4).map((p) => p.kind);
  assert.ok(rest.lastIndexOf("after") < rest.findIndex((k) => k !== "after") || !rest.some((k) => k !== "after") || rest.indexOf("after") === 0);
});

test("the quote link names the service, and the event carries no personal data", () => {
  assert.equal(quoteHref("gutter-cleaning"), "/quote?service=gutter-cleaning");
  assert.equal(quoteHref(null), "/quote");
  const event = quoteClickEvent({ service: "snow-removal", from: "viewer", id: "snow-job-06" });
  assert.equal(event.name, "quote_click");
  assert.deepEqual(Object.keys(event.params).sort(), ["link_source", "photo_id", "service"]);
});

/** Every source file of the new design. */
function newDesignFiles(): string[] {
  const walkCode = (dir: string): string[] =>
    !existsSync(dir)
      ? []
      : readdirSync(dir).flatMap((name) => {
          const full = path.join(dir, name);
          if (statSync(full).isDirectory()) return walkCode(full);
          return /\.tsx?$/.test(name) ? [full] : [];
        });
  return [path.join("app", "(v2)"), "components/v2", "components/ui2", "components/photos", "lib/photos", "lib/v2"].flatMap((d) =>
    walkCode(path.join(process.cwd(), d))
  );
}

test("the new design names photos only from the manifest, and never a private one", () => {
  const allowed = new Set(PHOTOS.map((p) => p.src));
  const files = newDesignFiles();
  assert.ok(files.length > 20, "the walk is not reaching the new design");
  const privateNames = PRIVATE_PHOTO_PATHS.map((src) => path.basename(src));
  for (const file of files) {
    const rel = path.relative(process.cwd(), file);
    const text = readFileSync(file, "utf8");
    for (const name of privateNames) assert.ok(!text.includes(name), `${rel} names ${name}`);
    if (rel === path.join("lib", "photos", "manifest.ts")) continue;
    for (const [src] of text.matchAll(/\/images\/(?:gallery|crew|fleet|careers|beforeafter)\/[^\s"'`?#]*/g)) {
      assert.ok(allowed.has(src), `${rel} uses ${src}, which is not in PHOTOS`);
    }
    assert.ok(!text.includes("private-photos"), `${rel} reaches into private-photos/`);
  }
});

test("the private list is not sent to visitors: nothing the site runs imports it", () => {
  const roots = ["app", "components", "lib"];
  const walkAll = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return walkAll(full);
      return /\.(?:tsx?|jsx?|mjs)$/.test(name) ? [full] : [];
    });
  const importers = roots
    .flatMap((r) => walkAll(path.join(process.cwd(), r)))
    .filter((f) => /(?:from|import|require)\s*\(?\s*["'][^"']*photos-private["']/.test(readFileSync(f, "utf8")))
    .map((f) => path.relative(process.cwd(), f));
  assert.deepEqual(importers, []);
});

test("the new Our work page keeps the old page's title, description and canonical", async () => {
  const { OUR_WORK_METADATA } = await import("../lib/photos/our-work-meta");
  const old = readFileSync(path.join(process.cwd(), "app", "our-work", "page.tsx"), "utf8");
  assert.ok(old.includes(`title: "${OUR_WORK_METADATA.title}"`));
  assert.ok(old.includes(`"${OUR_WORK_METADATA.description}"`));
  assert.ok(old.includes(`alternates: { canonical: "${OUR_WORK_METADATA.alternates.canonical}" }`));
  assert.ok(!old.includes("application/ld+json"), "the old page gained JSON-LD: copy it to the new page");
});
