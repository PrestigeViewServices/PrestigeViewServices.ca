import type { PrismaClient } from "@prisma/client";
import { getDb } from "./db";

/**
 * Fixed-window rate limiter backed by Postgres, so limits hold across
 * serverless instances.
 *
 * Two entry points, and which one a route uses is a decision:
 *
 *   rateLimit       FAILS OPEN when the store cannot be reached. For public
 *                   forms (quote request, support, apply): a real customer's
 *                   request is never refused because the limiter's table is
 *                   down.
 *   loginRateLimit  For sign-in routes. When the store cannot be reached it
 *                   counts in this server's memory instead, so an outage does
 *                   not mean unlimited password or PIN guesses.
 *
 * Usage: const { ok } = await rateLimit("quote-ip", ip, 5, 900);
 */
export async function rateLimit(
  scope: string,
  key: string,
  limit: number,
  windowSeconds: number,
  db: PrismaClient | null = getDb()
): Promise<{ ok: boolean; count: number }> {
  const count = await countInStore(bucketId(scope, key, windowSeconds, Date.now()), db);
  if (count === null) return { ok: true, count: 0 };
  return { ok: count <= limit, count };
}

/**
 * The limiter for sign-in routes (staff password, crew PIN, customer
 * password). Same limits and same shared store as rateLimit. The difference
 * is what happens when the store cannot be asked: instead of letting every
 * attempt through, the attempts are counted in this server's memory.
 *
 * That count is per server instance, so it is weaker than the shared one: on
 * a host that runs several instances an attacker gets the allowance once per
 * instance, not once in total. It is a floor for a bad day, not a replacement
 * for the shared store. It never makes sign-in stricter than normal: someone
 * who stays inside the usual allowance is never refused by it.
 *
 * Use it for the PER-CONNECTION limit only. A per-email (or per-account)
 * limit should stay on rateLimit: counted here, anyone who knows an email
 * could use up its allowance during an outage and keep its owner out.
 */
export async function loginRateLimit(
  scope: string,
  key: string,
  limit: number,
  windowSeconds: number,
  db: PrismaClient | null = getDb(),
  now: number = Date.now()
): Promise<{ ok: boolean; count: number; store: "shared" | "memory" }> {
  const id = bucketId(scope, key, windowSeconds, now);
  const shared = await countInStore(id, db);
  if (shared !== null) return { ok: shared <= limit, count: shared, store: "shared" };
  const count = countInMemory(id, windowSeconds, now);
  return { ok: count <= limit, count, store: "memory" };
}

function bucketId(scope: string, key: string, windowSeconds: number, now: number): string {
  const window = Math.floor(now / (windowSeconds * 1000));
  return `${scope}:${key}:${window}`.slice(0, 200);
}

/** This attempt's number in its window, or null when the store could not be asked. */
async function countInStore(id: string, db: PrismaClient | null): Promise<number | null> {
  if (!db) return null;
  try {
    const row = await db.rateLimitBucket.upsert({
      where: { id },
      create: { id },
      update: { count: { increment: 1 } },
    });
    // Opportunistic pruning of stale buckets (~2% of calls).
    if (Math.random() < 0.02) {
      db.rateLimitBucket
        .deleteMany({
          where: { updatedAt: { lt: new Date(Date.now() - 24 * 3600 * 1000) } },
        })
        .catch(() => {});
    }
    return row.count;
  } catch {
    return null;
  }
}

/* ---------- the in-memory floor for sign-in routes ---------- */

/** Most buckets kept. Sign-in attempts during an outage; a few thousand is plenty. */
const MEMORY_MAX_BUCKETS = 5000;
const memory = new Map<string, { count: number; expiresAt: number }>();

function countInMemory(id: string, windowSeconds: number, now: number): number {
  const hit = memory.get(id);
  if (hit && hit.expiresAt > now) {
    hit.count += 1;
    return hit.count;
  }
  if (memory.size >= MEMORY_MAX_BUCKETS) {
    for (const [k, v] of memory) if (v.expiresAt <= now) memory.delete(k);
    // Still full of live buckets: drop the oldest, never refuse to count.
    while (memory.size >= MEMORY_MAX_BUCKETS) {
      const oldest = memory.keys().next().value;
      if (oldest === undefined) break;
      memory.delete(oldest);
    }
  }
  memory.set(id, { count: 1, expiresAt: now + windowSeconds * 1000 });
  return 1;
}

/** Test hook: how many buckets the in-memory floor is holding. */
export function loginRateLimitMemorySize(): number {
  return memory.size;
}

/** Best client IP available behind Vercel's proxy. */
export function clientIp(req: Request): string {
  const h = (name: string) => req.headers.get(name) ?? "";
  return (
    h("x-real-ip") ||
    h("x-forwarded-for").split(",")[0].trim() ||
    "unknown"
  );
}

/** Standard 429 response. */
export function tooMany(message = "Too many attempts. Please wait a few minutes and try again.") {
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": "600" },
  });
}
