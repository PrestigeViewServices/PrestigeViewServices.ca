import { test } from "node:test";
import assert from "node:assert/strict";
import { crossSite } from "../lib/gameplan/http";
import { mayViewPhoto, signedPhotoOk, signedPhotoPath, thumbUrl } from "../lib/gameplan/photos";

const req = (headers: Record<string, string>) => new Request("https://prestigeviewservices.ca/api/crew/leads", { method: "POST", headers });

test("a write from this site passes; one from any other site is refused", () => {
  assert.equal(crossSite(req({ origin: "https://prestigeviewservices.ca", host: "prestigeviewservices.ca" })), false);
  assert.equal(crossSite(req({ origin: "https://evil.example", host: "prestigeviewservices.ca" })), true);
  assert.equal(crossSite(req({ origin: "https://app.prestigeviewservices.ca", host: "prestigeviewservices.ca" })), true, "a sister site is still another site");
  assert.equal(crossSite(req({ origin: "null", host: "prestigeviewservices.ca" })), true);
  assert.equal(crossSite(req({ "sec-fetch-site": "cross-site", host: "prestigeviewservices.ca" })), true);
  assert.equal(crossSite(req({ "sec-fetch-site": "same-site", host: "prestigeviewservices.ca" })), true);
  assert.equal(crossSite(req({ "sec-fetch-site": "same-origin", host: "prestigeviewservices.ca" })), false);
  assert.equal(crossSite(req({ host: "prestigeviewservices.ca" })), false, "not a browser page");
  assert.equal(crossSite(req({ origin: "https://prestigeviewservices.ca", host: "internal", "x-forwarded-host": "prestigeviewservices.ca" })), false);
});

test("a signed photo link works for one photo until it expires", () => {
  const secret = "test-secret-not-a-real-one";
  const now = Date.UTC(2026, 5, 1);
  const path = signedPhotoPath(secret, "photo1", 300, now);
  const q = new URL(path, "https://x.test").searchParams;
  assert.equal(signedPhotoOk(secret, "photo1", q.get("exp"), q.get("sig"), now + 299_000), true);
  assert.equal(signedPhotoOk(secret, "photo1", q.get("exp"), q.get("sig"), now + 301_000), false, "expired");
  assert.equal(signedPhotoOk(secret, "photo2", q.get("exp"), q.get("sig"), now), false, "another photo");
  assert.equal(signedPhotoOk("other", "photo1", q.get("exp"), q.get("sig"), now), false, "another key");
  assert.equal(signedPhotoOk(secret, "photo1", String(Number(q.get("exp")) + 9999), q.get("sig"), now), false, "stretched expiry");
  assert.equal(signedPhotoOk(secret, "photo1", null, null, now), false);
  assert.equal(signedPhotoOk("", "photo1", q.get("exp"), q.get("sig"), now), false);
});

test("a private photo opens for staff and its own crew only", () => {
  const photo = { crewId: "alpha" };
  assert.equal(mayViewPhoto(photo, { staff: true, crewId: null }), true);
  assert.equal(mayViewPhoto(photo, { staff: false, crewId: "alpha" }), true);
  assert.equal(mayViewPhoto(photo, { staff: false, crewId: "bravo" }), false);
  assert.equal(mayViewPhoto(photo, { staff: false, crewId: null }), false);
  assert.equal(mayViewPhoto({ crewId: null }, { staff: false, crewId: "alpha" }), false);
});

test("thumbnails work for both kinds of stored photo", () => {
  assert.equal(thumbUrl("/api/photos/abc"), "/api/photos/abc?size=thumb");
  assert.equal(thumbUrl("https://res.cloudinary.com/x/image/upload/v1/pvs/crew/a.jpg", 200), "https://res.cloudinary.com/x/image/upload/c_fill,w_200,h_200,q_auto,f_auto/v1/pvs/crew/a.jpg");
});
