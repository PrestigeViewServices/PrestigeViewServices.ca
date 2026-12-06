import { v2 as cloudinary } from "cloudinary";

/**
 * Cloudinary client. Lazy-configured per request — keeps env-var checks
 * close to the call site and avoids partial config at module load.
 *
 * Required env vars:
 *   CLOUDINARY_CLOUD_NAME
 *   CLOUDINARY_API_KEY
 *   CLOUDINARY_API_SECRET
 *
 * Generous free tier. Sign up at https://cloudinary.com.
 *
 * Uploaded photos land in the `pvs/gallery/<section>` folder for organisation.
 */

export const CLOUDINARY_ENV_VARS = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
] as const;

export function isCloudinaryConfigured(): boolean {
  return CLOUDINARY_ENV_VARS.every((k) => !!process.env[k]);
}

export function missingCloudinaryEnvVars(): string[] {
  return CLOUDINARY_ENV_VARS.filter((k) => !process.env[k]);
}

function configure() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export type UploadedPhoto = {
  url: string;
  publicId: string;
  width: number;
  height: number;
};

/** Uploads a buffer to Cloudinary under pvs/gallery/<section>. */
export async function uploadPhotoBuffer(
  buffer: Buffer,
  section: string
): Promise<UploadedPhoto> {
  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }
  configure();

  const safeSection = section.toLowerCase().replace(/[^a-z0-9-]/g, "-");

  return new Promise<UploadedPhoto>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `pvs/gallery/${safeSection}`,
        resource_type: "image",
        // Generate a reasonable web-optimized version automatically
        transformation: [{ quality: "auto", fetch_format: "auto" }],
      },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Upload failed"));
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: result.width,
          height: result.height,
        });
      }
    );
    stream.end(buffer);
  });
}

/**
 * Uploads a crew job photo under pvs/crew/<folder> (e.g. stops/<stopId>).
 * Phones send 3 to 8 MB JPEGs; the client downsizes before upload and
 * Cloudinary serves an auto-quality version, so the stored original is fine.
 */
export async function uploadCrewPhoto(
  buffer: Buffer,
  folder: string
): Promise<UploadedPhoto> {
  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }
  configure();
  const safe = folder.toLowerCase().replace(/[^a-z0-9/_-]/g, "-");
  return new Promise<UploadedPhoto>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `pvs/crew/${safe}`,
        resource_type: "image",
        transformation: [{ quality: "auto", fetch_format: "auto" }],
      },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Upload failed"));
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: result.width,
          height: result.height,
        });
      }
    );
    stream.end(buffer);
  });
}

/** Removes a photo from Cloudinary by public_id. Best-effort. */
export async function deletePhotoByPublicId(publicId: string) {
  if (!isCloudinaryConfigured()) return;
  configure();
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("Cloudinary destroy failed for", publicId, err);
  }
}

export type UploadedFile = { url: string; publicId: string; bytes: number };

/**
 * Uploads a CRM attachment (photo or document) under pvs/crm/<folder>.
 * `resource_type: auto` lets Cloudinary store PDFs as well as images.
 */
export async function uploadCrmFile(
  buffer: Buffer,
  folder: string
): Promise<UploadedFile> {
  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }
  configure();
  const safe = folder.toLowerCase().replace(/[^a-z0-9/_-]/g, "-");
  return new Promise<UploadedFile>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `pvs/crm/${safe}`, resource_type: "auto" },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Upload failed"));
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          bytes: result.bytes,
        });
      }
    );
    stream.end(buffer);
  });
}

// ---- Private crew photos (Game Plan Phase 1) --------------------------------
//
// Stored as Cloudinary "authenticated" images: there is no public address for
// them at all. The site hands them out itself, through /api/photos/<id>,
// after checking who is asking.

/** Stores an already-prepared JPEG privately under pvs/crew-private/<folder>. */
export async function uploadPrivateImage(buffer: Buffer, folder: string): Promise<{ publicId: string; bytes: number }> {
  if (!isCloudinaryConfigured()) throw new Error("Cloudinary is not configured");
  configure();
  const safe = folder.toLowerCase().replace(/[^a-z0-9/_-]/g, "-");
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `pvs/crew-private/${safe}`, resource_type: "image", type: "authenticated", format: "jpg" },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Upload failed"));
        resolve({ publicId: result.public_id, bytes: result.bytes });
      }
    );
    stream.end(buffer);
  });
}

/**
 * A link to a private image that stops working after `seconds`. Used only on
 * the server, to fetch the bytes; it is never sent to a browser.
 */
export function privateImageUrl(publicId: string, seconds = 120): string {
  configure();
  return cloudinary.utils.private_download_url(publicId, "jpg", {
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + seconds,
  });
}

/** The address a private image would have if it were public. Used by the self-test to prove it is not. */
export function unsignedImageUrl(publicId: string): string {
  configure();
  return cloudinary.url(publicId, { type: "authenticated", resource_type: "image", format: "jpg", secure: true, sign_url: false });
}

export async function deletePrivateImage(publicId: string): Promise<void> {
  if (!isCloudinaryConfigured()) return;
  configure();
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image", type: "authenticated", invalidate: true });
  } catch (err) {
    console.error("Cloudinary destroy failed for a private image", err);
  }
}
