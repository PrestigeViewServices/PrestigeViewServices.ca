import { createHmac, timingSafeEqual } from "node:crypto";
import { crmOn } from "./crm/enabled";
import { dispatchSsoConfig } from "./dispatch-sso";

/**
 * The signed line from the website to PVS Dispatch's `crm-bridge` function.
 *
 * Every call is a POST of JSON, signed with a secret both sides hold
 * (PVS_BRIDGE_SECRET): the signature is hex HMAC-SHA256 of
 * `${unix seconds}.${raw body}`. Dispatch refuses a call that is unsigned,
 * badly signed, more than five minutes old or new, or over 256 KB.
 *
 * It is OFF unless all of these hold, so a preview or a laptop never reaches
 * Dispatch:
 *   - VERCEL_ENV is exactly "production";
 *   - DISPATCH_SUPABASE_URL and DISPATCH_SUPABASE_KEY are set (the same pair the
 *     one sign-in hand-over uses; configuration, not secrets);
 *   - PVS_BRIDGE_SECRET is set and at least 32 characters.
 * The secret is read from the environment only, and never logged or shown.
 *
 * It also sends nothing while the CRM is switched off (lib/crm/enabled.ts):
 * the CRM's visits are the only thing this line ever carried.
 */

export type BridgeConfig = { url: string; key: string; secret: string };

export const MIN_SECRET = 32;
export const MAX_SKEW_S = 300;
export const MAX_BODY = 256 * 1024;

export function dispatchBridgeConfig(env: Record<string, string | undefined> = process.env): BridgeConfig | null {
  if ((env.VERCEL_ENV ?? "").trim() !== "production") return null;
  const base = dispatchSsoConfig(env);
  if (!base) return null;
  const secret = (env.PVS_BRIDGE_SECRET ?? "").trim();
  if (secret.length < MIN_SECRET) return null;
  return { ...base, secret };
}

/** Which parts are in place, for the settings page. Only yes or no: no value is ever returned. */
export function bridgeReadiness(env: Record<string, string | undefined> = process.env) {
  const secret = (env.PVS_BRIDGE_SECRET ?? "").trim();
  return {
    production: (env.VERCEL_ENV ?? "").trim() === "production",
    address: !!dispatchSsoConfig(env),
    secret: secret.length >= MIN_SECRET,
    secretTooShort: secret.length > 0 && secret.length < MIN_SECRET,
  };
}

export function signBridge(secret: string, ts: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
}

/**
 * The same check Dispatch makes, kept here so both sides can be tested
 * against one vector. Constant-time compare; any failure is just `false`.
 */
export function verifyBridgeSignature(secret: string, ts: string | number, rawBody: string, sig: string, nowS: number = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || secret.length < MIN_SECRET) return false;
  const t = typeof ts === "number" ? ts : /^\d{1,12}$/.test(ts) ? Number(ts) : NaN;
  if (!Number.isFinite(t) || Math.abs(nowS - t) > MAX_SKEW_S) return false;
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const want = Buffer.from(signBridge(secret, t, rawBody), "hex");
  const got = Buffer.from(sig, "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type BridgeResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** Plain words for a refusal, safe to store on a visit and show to staff. Never echoes what Dispatch sent back. */
function problem(status: number, code: string): string {
  if (status === 0) return "PVS Dispatch could not be reached. It will try again.";
  if (status === 403) return "PVS Dispatch refused the signature. Check that PVS_BRIDGE_SECRET is the same on both sides.";
  if (status === 503) return "PVS Dispatch is not set up for the website yet (its PVS_BRIDGE_SECRET is missing).";
  if (status === 413) return "Too much was sent at once. It will try again in smaller pieces.";
  if (status === 400) return `PVS Dispatch did not accept what was sent (${code || "bad request"}).`;
  return `PVS Dispatch answered with an error (${status}). It will try again.`;
}

export async function callBridge<T>(
  cfg: BridgeConfig,
  payload: Record<string, unknown>,
  opts: { fetchImpl?: FetchLike; nowS?: number; timeoutMs?: number } = {},
): Promise<BridgeResult<T>> {
  if (!crmOn()) return { ok: false, status: 0, error: "The CRM is switched off, so nothing is sent to PVS Dispatch." };
  const raw = JSON.stringify(payload);
  if (Buffer.byteLength(raw) > MAX_BODY) return { ok: false, status: 413, error: problem(413, "") };
  const ts = opts.nowS ?? Math.floor(Date.now() / 1000);
  const f = opts.fetchImpl ?? fetch;
  try {
    const res = await f(`${cfg.url}/functions/v1/crm-bridge`, {
      method: "POST",
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-pvs-ts": String(ts),
        "x-pvs-sig": signBridge(cfg.secret, ts, raw),
      },
      body: raw,
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    });
    const body = (await res.json().catch(() => null)) as (T & { ok?: unknown; error?: unknown }) | null;
    if (!res.ok || !body || body.ok !== true) {
      const code = body && typeof body.error === "string" ? body.error.replace(/[^a-z_]/gi, "").slice(0, 40) : "";
      return { ok: false, status: res.ok ? 502 : res.status, error: problem(res.ok ? 502 : res.status, code) };
    }
    return { ok: true, data: body };
  } catch {
    return { ok: false, status: 0, error: problem(0, "") };
  }
}
