import { createHash, timingSafeEqual } from "node:crypto";

/**
 * True when an Authorization header is exactly `Bearer ${CRON_SECRET}`.
 *
 * Constant time: both sides are hashed first, so neither a wrong byte nor a
 * wrong length shows in how long the answer takes. False when the secret is
 * not set. The secret is read from the environment only and never logged.
 */
export function cronAuthorized(header: string | null | undefined, secret: string | undefined = process.env.CRON_SECRET): boolean {
  const s = (secret ?? "").trim();
  if (!s) return false;
  const want = createHash("sha256").update(`Bearer ${s}`).digest();
  const got = createHash("sha256").update(header ?? "").digest();
  return timingSafeEqual(want, got);
}
