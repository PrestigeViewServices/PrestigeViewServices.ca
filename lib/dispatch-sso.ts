/**
 * Checks a PVS Dispatch session for the one sign-in hand-over.
 *
 * The Dispatch app sends the session token it already holds. Nothing in the
 * token is trusted as sent: it is shown to Dispatch's own sign-in server,
 * which answers who it belongs to (or refuses it when it is forged, expired
 * or signed out). The access level is then read from Dispatch's account
 * table, as that same person. Only "admin", and never a shared tablet login,
 * passes.
 *
 * Why this is safe to rely on: in Dispatch nobody can sign themselves up,
 * nobody can change their own access level, and only an admin can create
 * accounts, change levels or reset passwords.
 *
 * It is OFF until both variables are set on the deployment:
 *   DISPATCH_SUPABASE_URL   the Dispatch project address
 *   DISPATCH_SUPABASE_KEY   its publishable key (the one the app itself ships)
 * Neither is a secret, but they are configuration, so they stay out of the
 * code.
 */

export type DispatchSsoConfig = { url: string; key: string };

export function dispatchSsoConfig(
  env: Record<string, string | undefined> = process.env
): DispatchSsoConfig | null {
  const url = (env.DISPATCH_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (env.DISPATCH_SUPABASE_KEY ?? "").trim();
  if (!url || !key) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  // Tokens only ever travel over HTTPS (plain HTTP is for a local test stand-in).
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) return null;
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  return { url: parsed.origin, key };
}

export type DispatchSsoResult =
  | { ok: true; username: string; name: string | null }
  | { ok: false; reason: "bad-token" | "no-profile" | "not-admin" | "unreachable" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function verifyDispatchAdmin(
  token: string,
  cfg: DispatchSsoConfig,
  fetchImpl: FetchLike = fetch
): Promise<DispatchSsoResult> {
  const headers = {
    apikey: cfg.key,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  const call = (path: string) =>
    fetchImpl(`${cfg.url}${path}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });

  try {
    // 1. Whose session is this? Dispatch's sign-in server decides.
    const who = await call("/auth/v1/user");
    if (!who.ok) return { ok: false, reason: "bad-token" };
    const user = (await who.json().catch(() => null)) as { id?: unknown } | null;
    const id = typeof user?.id === "string" ? user.id : "";
    if (!UUID.test(id)) return { ok: false, reason: "bad-token" };

    // 2. What may that person do? Read as them, so Dispatch's own rules apply.
    const res = await call(
      `/rest/v1/cmd_profiles?id=eq.${id}&select=id,username,full_name,role,is_tablet`
    );
    if (!res.ok) return { ok: false, reason: "no-profile" };
    const rows = (await res.json().catch(() => null)) as unknown;
    if (!Array.isArray(rows) || rows.length !== 1) return { ok: false, reason: "no-profile" };
    const p = rows[0] as {
      id?: unknown;
      username?: unknown;
      full_name?: unknown;
      role?: unknown;
      is_tablet?: unknown;
    };
    if (p.id !== id) return { ok: false, reason: "no-profile" };
    if (p.role !== "admin" || p.is_tablet === true) return { ok: false, reason: "not-admin" };
    return {
      ok: true,
      username: typeof p.username === "string" ? p.username : "admin",
      name: typeof p.full_name === "string" && p.full_name.trim() ? p.full_name.trim() : null,
    };
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}
