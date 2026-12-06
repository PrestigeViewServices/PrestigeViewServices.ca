/**
 * Photo addresses, safe to import anywhere (browser included).
 *
 * A crew photo is stored one of two ways: as a public Cloudinary address
 * (how it has always been), or as "/api/photos/<id>", which this site hands
 * out only to people allowed to see it.
 */
export const PRIVATE_PREFIX = "/api/photos/";

/** The address of a small version of a stored photo, whichever way it was stored. */
export function thumbUrl(url: string, size = 400): string {
  if (url.startsWith(PRIVATE_PREFIX)) return `${url}${url.includes("?") ? "&" : "?"}size=thumb`;
  return url.replace("/upload/", `/upload/c_fill,w_${size},h_${size},q_auto,f_auto/`);
}
