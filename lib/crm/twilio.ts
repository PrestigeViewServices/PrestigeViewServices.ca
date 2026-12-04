import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio webhook signature check, with no SDK.
 *
 * Twilio signs each request: HMAC-SHA1, keyed by the account's auth token,
 * over the exact webhook URL followed by every POST field name and value,
 * sorted by name and joined with nothing in between. The result, base64, is
 * in the X-Twilio-Signature header. A request that fails this check did not
 * come from Twilio and is refused.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
}

export function validTwilioRequest(authToken: string | undefined, url: string, params: Record<string, string>, header: string | null): boolean {
  if (!authToken || !header) return false;
  const want = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}
