import { createHmac, timingSafeEqual } from "node:crypto";
import { siteConfig } from "@/lib/site";

/**
 * Secure client links: quotes, job complete pages, invoices and the client hub.
 *
 * A link is the record id plus a signature: the first 22 characters of
 * HMAC-SHA256(secret, "quote:<id>:<linkVersion>"). Nothing secret is stored in
 * the database, a link cannot be guessed, and bumping the record's
 * linkVersion cancels every link sent so far.
 *
 * The secret is CRM_LINK_SECRET, else ADMIN_SESSION_SECRET. The admin
 * PASSWORD is deliberately never used: a link is public, and a signature made
 * from a password would let anyone holding a link test password guesses.
 * With no secret set, links cannot be made or opened (fail closed).
 */

const ID = /^c[a-z0-9]{15,35}$/;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

function key(): Buffer | null {
  const raw = (process.env.CRM_LINK_SECRET || process.env.ADMIN_SESSION_SECRET || "").trim();
  if (raw.length < 16) return null;
  // Domain separation: this key is never the one that signs staff sessions.
  return createHmac("sha256", raw).update("pvs-crm-client-links-v1").digest();
}

export function linksConfigured(): boolean {
  return key() !== null;
}

function sign(scope: string, id: string, version: number): string | null {
  const k = key();
  if (!k) return null;
  return createHmac("sha256", k).update(`${scope}:${id}:${version}`).digest("base64url").slice(0, 22);
}

/** "/q/<id>-<token>", or null when no link secret is set. */
export function quotePath(id: string, linkVersion: number): string | null {
  const token = sign("quote", id, linkVersion);
  return token ? `/q/${id}-${token}` : null;
}

export function parseSlug(slug: string): { id: string; token: string } | null {
  const at = slug.indexOf("-");
  if (at < 0) return null;
  const id = slug.slice(0, at);
  const token = slug.slice(at + 1);
  if (!ID.test(id) || !TOKEN.test(token)) return null;
  return { id, token };
}

export function checkQuoteToken(id: string, linkVersion: number, token: string): boolean {
  const want = sign("quote", id, linkVersion);
  if (!want || !TOKEN.test(token)) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "/v/<id>-<token>": the private "your visit" page (summary and crew photos). */
export function visitPath(id: string, linkVersion: number): string | null {
  const token = sign("visit", id, linkVersion);
  return token ? `/v/${id}-${token}` : null;
}

export function checkVisitToken(id: string, linkVersion: number, token: string): boolean {
  const want = sign("visit", id, linkVersion);
  if (!want || !TOKEN.test(token)) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function check(scope: string, id: string, version: number, token: string): boolean {
  const want = sign(scope, id, version);
  if (!want || !TOKEN.test(token)) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "/pay/<id>-<token>": a client's invoice, where they can pay it. */
export function invoicePath(id: string, linkVersion: number): string | null {
  const token = sign("invoice", id, linkVersion);
  return token ? `/pay/${id}-${token}` : null;
}
export const checkInvoiceToken = (id: string, linkVersion: number, token: string) => check("invoice", id, linkVersion, token);

/** "/hub/<client id>-<token>": the client hub (visits, quotes, invoices, ask for more work). */
export function hubPath(customerId: string, hubLinkVersion: number): string | null {
  const token = sign("hub", customerId, hubLinkVersion);
  return token ? `/hub/${customerId}-${token}` : null;
}
export const checkHubToken = (customerId: string, hubLinkVersion: number, token: string) => check("hub", customerId, hubLinkVersion, token);

/** The public address of the site, with no trailing slash. */
export function siteOrigin(): string {
  return siteConfig.url.replace(/\/+$/, "");
}
