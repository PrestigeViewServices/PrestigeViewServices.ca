import sharp from "sharp";

/**
 * Every crew photo goes through here before it is stored.
 *
 *   - The file's own bytes decide whether it is a photo. The type the phone
 *     claims is ignored.
 *   - It is re-encoded as a JPEG no larger than 1600 px. Re-encoding drops
 *     all metadata, so the GPS position, phone model and timestamps that a
 *     camera hides inside a photo never reach storage.
 *   - A small thumbnail is made at the same time for grids.
 */

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
export const MAX_PHOTO_EDGE = 1600;
export const THUMB_EDGE = 480;

export type ImageProblem = "empty" | "too_big" | "not_a_photo" | "unreadable";

export class ImageError extends Error {
  constructor(public readonly problem: ImageProblem) {
    super(
      problem === "too_big"
        ? "One photo is too big. Try again."
        : problem === "not_a_photo"
          ? "Photos must be JPG, PNG or WebP."
          : problem === "empty"
            ? "One photo was empty. Take it again."
            : "One photo could not be read. Take it again."
    );
  }
}

export type PhotoKind = "jpeg" | "png" | "webp";

/** What the first bytes say the file is, or null. */
export function sniffPhoto(buf: Buffer): PhotoKind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

export type PreparedPhoto = { full: Buffer; thumb: Buffer; width: number; height: number };

export async function preparePhoto(input: Buffer): Promise<PreparedPhoto> {
  if (!input.length) throw new ImageError("empty");
  if (input.length > MAX_PHOTO_BYTES) throw new ImageError("too_big");
  if (!sniffPhoto(input)) throw new ImageError("not_a_photo");
  try {
    // rotate() with no argument turns the picture the way the camera held it,
    // using the orientation tag, before that tag is dropped with the rest.
    const base = sharp(input, { failOn: "error", limitInputPixels: 60_000_000 }).rotate();
    const { data: full, info } = await base
      .clone()
      .resize({ width: MAX_PHOTO_EDGE, height: MAX_PHOTO_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base
      .clone()
      .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return { full, thumb, width: info.width, height: info.height };
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError("unreadable");
  }
}
