import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { ImageError, MAX_PHOTO_BYTES, MAX_PHOTO_EDGE, preparePhoto, sniffPhoto, THUMB_EDGE } from "../lib/gameplan/images";

/** Photo uploads: real type by content, size limit, and location data stripped. */

async function photoWithGps(width = 2400, height = 1800): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 60 } } })
    .withExif({
      IFD0: { Make: "TestPhone", Model: "T-1000" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "45/1 53/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "77/1 16/1 0/1" },
    })
    .jpeg()
    .toBuffer();
}

const problemOf = async (buf: Buffer) => {
  try {
    await preparePhoto(buf);
    return "accepted";
  } catch (err) {
    return err instanceof ImageError ? err.problem : `other: ${String(err)}`;
  }
};

test("the test photo really does carry a GPS position", async () => {
  const meta = await sharp(await photoWithGps()).metadata();
  assert.ok(meta.exif && meta.exif.length > 0);
  assert.ok(meta.exif.includes(Buffer.from("TestPhone")));
});

test("a stored photo has no location or camera data and is at most 1600 px", async () => {
  const out = await preparePhoto(await photoWithGps());
  for (const buf of [out.full, out.thumb]) {
    const meta = await sharp(buf).metadata();
    assert.equal(meta.format, "jpeg");
    assert.equal(meta.exif, undefined, "no EXIF block at all");
    assert.equal(meta.xmp, undefined);
    assert.equal(buf.includes(Buffer.from("TestPhone")), false);
    assert.equal(buf.includes(Buffer.from("GPS")), false);
  }
  assert.equal(Math.max(out.width, out.height), MAX_PHOTO_EDGE);
  const t = await sharp(out.thumb).metadata();
  assert.equal(Math.max(t.width ?? 0, t.height ?? 0), THUMB_EDGE);
});

test("a photo taken sideways is stored the right way up", async () => {
  const sideways = await sharp({ create: { width: 800, height: 400, channels: 3, background: "#888" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const out = await preparePhoto(sideways);
  assert.deepEqual([out.width, out.height], [400, 800]);
});

test("PNG and WebP are accepted and come out as JPEG", async () => {
  const png = await sharp({ create: { width: 50, height: 50, channels: 4, background: "#fff" } }).png().toBuffer();
  const webp = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#fff" } }).webp().toBuffer();
  assert.equal(sniffPhoto(png), "png");
  assert.equal(sniffPhoto(webp), "webp");
  assert.equal((await sharp((await preparePhoto(png)).full).metadata()).format, "jpeg");
  assert.equal((await sharp((await preparePhoto(webp)).full).metadata()).format, "jpeg");
});

test("files that are not photos are refused, whatever they are named", async () => {
  assert.equal(await problemOf(Buffer.alloc(0)), "empty");
  assert.equal(await problemOf(Buffer.from("<html><script>alert(1)</script></html>")), "not_a_photo");
  assert.equal(await problemOf(Buffer.from("%PDF-1.7 not a picture")), "not_a_photo");
  assert.equal(await problemOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), "not_a_photo");
  assert.equal(await problemOf(Buffer.from("GIF89a..........")), "not_a_photo");
  // Starts like a JPEG, then garbage.
  assert.equal(await problemOf(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)])), "unreadable");
});

test("a photo over the size limit is refused", async () => {
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_PHOTO_BYTES)]);
  assert.equal(await problemOf(big), "too_big");
});
