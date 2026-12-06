import { createHmac, timingSafeEqual } from "crypto";
import type { PrismaClient } from "@prisma/client";
import { deletePrivateImage, isCloudinaryConfigured, privateImageUrl, unsignedImageUrl, uploadCrewPhoto, uploadPrivateImage } from "../cloudinary";
import { preparePhoto } from "./images";
import { PRIVATE_PREFIX, thumbUrl } from "./photo-url";

export { PRIVATE_PREFIX, thumbUrl };

/**
 * Where crew photos go.
 *
 * Every photo is checked and stripped of location data first (images.ts).
 * Then, depending on one owner switch:
 *
 *   private (the goal)  stored with no public address; the stop keeps the
 *                       link "/api/photos/<id>", which only staff and that
 *                       stop's own crew can open.
 *   public (as before)  stored as an ordinary Cloudinary image; the stop
 *                       keeps its https address.
 *
 * The switch starts off, because private storage depends on the Cloudinary
 * account allowing it. The Team page has a self-test that proves it works on
 * the real account before the owner turns it on. Photos stored before the
 * switch stay where they are.
 */

type Db = PrismaClient;

export const SETTING_PRIVATE_PHOTOS = "crewPrivatePhotos";

export async function privatePhotosOn(db: Db): Promise<boolean> {
  const row = await db.crewSetting.findUnique({ where: { key: SETTING_PRIVATE_PHOTOS } });
  return row?.value === "1";
}

export type PhotoOwner = { crewId: string; memberId: string; stopId?: string | null; issueId?: string | null };

/** Stores one photo and returns the link to keep on the stop or issue. Throws ImageError for a bad file. */
export async function storeCrewPhoto(db: Db, raw: Buffer, folder: string, owner: PhotoOwner): Promise<string> {
  const photo = await preparePhoto(raw);
  if (!(await privatePhotosOn(db))) {
    const up = await uploadCrewPhoto(photo.full, folder);
    return up.url;
  }
  const [full, thumb] = await Promise.all([uploadPrivateImage(photo.full, folder), uploadPrivateImage(photo.thumb, `${folder}/thumbs`)]);
  const row = await db.crewPhoto.create({
    data: {
      publicId: full.publicId,
      thumbPublicId: thumb.publicId,
      crewId: owner.crewId,
      stopId: owner.stopId ?? null,
      issueId: owner.issueId ?? null,
      uploadedById: owner.memberId,
      bytes: full.bytes,
      width: photo.width,
      height: photo.height,
    },
  });
  return `${PRIVATE_PREFIX}${row.id}`;
}

// ---- Short-lived signed links -------------------------------------------------
//
// A page that shows a private photo to someone without a staff or crew
// session (none does today) adds ?exp=&sig= made here. The link works until
// `exp` and for that one photo.

function linkSig(secret: string, id: string, exp: number): string {
  return createHmac("sha256", secret).update(`pvs-photo.${id}.${exp}`).digest("hex").slice(0, 32);
}

export function signedPhotoPath(secret: string, id: string, seconds = 300, now: number = Date.now()): string {
  const exp = Math.floor(now / 1000) + seconds;
  return `${PRIVATE_PREFIX}${id}?exp=${exp}&sig=${linkSig(secret, id, exp)}`;
}

export function signedPhotoOk(secret: string, id: string, exp: string | null, sig: string | null, now: number = Date.now()): boolean {
  if (!secret || !exp || !sig) return false;
  const e = Number(exp);
  if (!Number.isInteger(e) || e * 1000 < now) return false;
  const want = Buffer.from(linkSig(secret, id, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Who may open a private photo: any staff member, or a member of the crew it belongs to. */
export function mayViewPhoto(photo: { crewId: string | null }, viewer: { staff: boolean; crewId: string | null }): boolean {
  if (viewer.staff) return true;
  return !!viewer.crewId && !!photo.crewId && viewer.crewId === photo.crewId;
}

// ---- Self-test ----------------------------------------------------------------

export type PhotoSelfTest = { ok: boolean; steps: { label: string; ok: boolean; detail?: string }[] };

/**
 * Proves private storage works on the real Cloudinary account: stores a tiny
 * test image privately, reads it back through a short-lived link, confirms it
 * cannot be read without one, then deletes it. Leaves nothing behind.
 */
export async function testPrivateStorage(fetcher: typeof fetch = fetch): Promise<PhotoSelfTest> {
  const steps: PhotoSelfTest["steps"] = [];
  const step = (label: string, ok: boolean, detail?: string) => {
    steps.push({ label, ok, detail });
    return ok;
  };
  if (!step("Photo storage is connected", isCloudinaryConfigured())) return { ok: false, steps };
  let publicId: string | null = null;
  try {
    const sharp = (await import("sharp")).default;
    const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#1e3a8a" } }).jpeg().toBuffer();
    const up = await uploadPrivateImage(tiny, "self-test");
    publicId = up.publicId;
    step("Stored a test image privately", true);
    const viaLink = await fetcher(privateImageUrl(publicId, 60));
    step("A short-lived link opens it", viaLink.ok && (viaLink.headers.get("content-type") ?? "").startsWith("image/"), `answer ${viaLink.status}`);
    const direct = await fetcher(unsignedImageUrl(publicId));
    step("Without a link it cannot be opened", !direct.ok, `answer ${direct.status}`);
  } catch (err) {
    step("Storage accepted the test", false, err instanceof Error ? err.message.slice(0, 160) : "unknown error");
  } finally {
    if (publicId) {
      await deletePrivateImage(publicId);
      step("Deleted the test image", true);
    }
  }
  return { ok: steps.every((s) => s.ok), steps };
}
