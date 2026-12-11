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

import type { ScoutRole } from "./pass-advisor/app-contract";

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

/** The account row as Dispatch answered it, before any rule is applied. */
type ProfileRow = {
  id?: unknown;
  username?: unknown;
  full_name?: unknown;
  role?: unknown;
  is_tablet?: unknown;
  disabled_at?: unknown;
};

type Lookup =
  | { ok: true; id: string; row: ProfileRow; call: (path: string) => Promise<Response> }
  | { ok: false; reason: "bad-token" | "no-profile" };

/**
 * The two steps every check shares: ask Dispatch's sign-in server whose
 * session this is, then read that person's account row AS THEM (so
 * Dispatch's own row rules apply). Network failures throw; the callers turn
 * a throw into "unreachable".
 */
async function lookUp(token: string, cfg: DispatchSsoConfig, fetchImpl: FetchLike, select: string): Promise<Lookup> {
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

  // 1. Whose session is this? Dispatch's sign-in server decides.
  const who = await call("/auth/v1/user");
  if (!who.ok) return { ok: false, reason: "bad-token" };
  const user = (await who.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof user?.id === "string" ? user.id : "";
  if (!UUID.test(id)) return { ok: false, reason: "bad-token" };

  // 2. What may that person do? Read as them, so Dispatch's own rules apply.
  const res = await call(`/rest/v1/cmd_profiles?id=eq.${id}&select=${select}`);
  if (!res.ok) return { ok: false, reason: "no-profile" };
  const rows = (await res.json().catch(() => null)) as unknown;
  if (!Array.isArray(rows) || rows.length !== 1) return { ok: false, reason: "no-profile" };
  const row = rows[0] as ProfileRow;
  // A null row throws here, which the callers answer as "unreachable", as before.
  if (row.id !== id) return { ok: false, reason: "no-profile" };
  return { ok: true, id, row, call };
}

export async function verifyDispatchAdmin(
  token: string,
  cfg: DispatchSsoConfig,
  fetchImpl: FetchLike = fetch
): Promise<DispatchSsoResult> {
  try {
    const found = await lookUp(token, cfg, fetchImpl, "id,username,full_name,role,is_tablet");
    if (!found.ok) return found;
    const p = found.row;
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

// ---------------------------------------------------------------------------
// Scout in My PVS: the wider check for the Scout screen in the app
// ---------------------------------------------------------------------------

/** The permission in My PVS that opens Scout (src/lib/permissions.ts in the app). */
export const ADVISOR_CAP = "advisor.use";

/** The access levels that hold "advisor.use" in My PVS unless the owner switched it off for one account. */
const ADVISOR_ROLES: readonly ScoutRole[] = ["admin", "manager", "dispatcher"];

/** Every access level My PVS knows. Anything else in the role column is refused. */
const DISPATCH_ROLES = [
  "admin", "manager", "dispatcher", "field_supervisor", "shop_supervisor", "office", "crew_lead", "yard", "crew",
] as const;

export type DispatchMemberResult =
  | { ok: true; role: ScoutRole; name: string; userId: string }
  | { ok: false; reason: "bad-token" | "no-profile" | "forbidden" | "unreachable" };

/**
 * May this My PVS session use Scout from inside the app?
 *
 * The same two steps as verifyDispatchAdmin (Dispatch's sign-in server says
 * who it is, the account row is read as them), then the app's own rule for
 * "advisor.use", the way canAccount() in the app applies it:
 *
 *  - a shared truck tablet login: never (the contract says so, whatever the
 *    access level);
 *  - a switched-off account (disabled_at set): never. Dispatch hides the row
 *    from a switched-off account anyway, so this is a second lock;
 *  - an owner ("admin") account: always. In My PVS a per-account switch
 *    never applies to the owner;
 *  - any other account: the owner's switch for "advisor.use" when there is
 *    one (cmd_account_caps; allow=false takes it away from a manager or a
 *    dispatcher, allow=true hands it to another access level), otherwise the
 *    access level: manager and dispatcher hold it, the rest do not.
 *
 * Why the switch can be trusted: the row rules on cmd_account_caps let a
 * signed-in member read their own switches, and nobody but the owner can
 * write them (writes go only through cmd_set_account_cap, which checks for
 * the owner). If the switches cannot be read the answer is no: a switch we
 * cannot see might be the one that takes Scout away.
 *
 * `role` is what Scout uses to decide what to show (money is for "admin"
 * only). An account that holds Scout through an owner's switch but is not a
 * manager or dispatcher is shown Scout at the dispatcher level.
 */
export async function verifyDispatchMember(
  token: string,
  cfg: DispatchSsoConfig,
  fetchImpl: FetchLike = fetch
): Promise<DispatchMemberResult> {
  try {
    const found = await lookUp(token, cfg, fetchImpl, "id,username,full_name,role,is_tablet,disabled_at");
    if (!found.ok) return found;
    const p = found.row;
    const role = typeof p.role === "string" && (DISPATCH_ROLES as readonly string[]).includes(p.role) ? p.role : null;
    if (!role) return { ok: false, reason: "forbidden" };
    // Anything but a plain "no" (false, or nothing) is treated as a tablet or a switched-off account.
    if (p.is_tablet !== false && p.is_tablet != null) return { ok: false, reason: "forbidden" };
    if (p.disabled_at != null) return { ok: false, reason: "forbidden" };

    let allowed: boolean;
    if (role === "admin") {
      allowed = true;
    } else {
      const res = await found.call(`/rest/v1/cmd_account_caps?user_id=eq.${found.id}&cap=eq.${ADVISOR_CAP}&select=cap,allow`);
      if (!res.ok) return { ok: false, reason: "unreachable" };
      const rows = (await res.json().catch(() => null)) as unknown;
      if (!Array.isArray(rows)) return { ok: false, reason: "unreachable" };
      let override: boolean | null = null;
      for (const r of rows as { cap?: unknown; allow?: unknown }[]) {
        if (r && typeof r === "object" && r.cap === ADVISOR_CAP && typeof r.allow === "boolean") override = r.allow;
      }
      allowed = override ?? (ADVISOR_ROLES as readonly string[]).includes(role);
    }
    if (!allowed) return { ok: false, reason: "forbidden" };

    const name =
      typeof p.full_name === "string" && p.full_name.trim()
        ? p.full_name.trim()
        : typeof p.username === "string" && p.username.trim()
          ? p.username.trim()
          : "My PVS user";
    const scoutRole: ScoutRole = (ADVISOR_ROLES as readonly string[]).includes(role) ? (role as ScoutRole) : "dispatcher";
    return { ok: true, role: scoutRole, name: name.slice(0, 80), userId: found.id };
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}
