import { revalidatePath } from "next/cache";
import { LifeBuoy, TriangleAlert, Users } from "lucide-react";
import { getSession, requireRole } from "@/lib/auth";
import {
  ADMIN_CREDENTIAL_ID,
  MIN_ADMIN_PASSWORD_LENGTH,
  adminAccountRoles,
  setAdminAccountRole,
  createAdminAccount,
  deleteAdminAccount,
  listAdminCredentials,
  setAdminAccountEmail,
  setAdminAccountPassword,
} from "@/lib/admin-credentials";
import { isRecoveryLoginConfigured } from "@/lib/admin-session";
import {
  SignInsManager,
  type ActionState,
  type SignInRow,
} from "@/components/admin/sign-ins-manager";
import { crmOn } from "@/lib/crm/enabled";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { OwnerOnly } from "@/components/admin/crm/owner-only";

export const dynamic = "force-dynamic";

/**
 * Dashboard sign-ins.
 *
 * Any number of admins can exist, each with their own email and password,
 * created right here. They all get the SAME full access — there is no admin
 * hierarchy in this dashboard, so only add people you'd trust with the
 * whole business.
 *
 * Behind all of them sits the recovery login (ADMIN_EMAIL +
 * ADMIN_PASSWORD from the hosting environment), which always works. That is
 * the way back in if a password is forgotten or Postgres is unreachable.
 */
export default async function AdminAccountPage() {
  // Owner only: an office sign-in must not be able to add sign-ins or
  // promote itself.
  const session = await getSession();
  if (session?.staffRole !== "owner") return <OwnerOnly what="Managing sign-ins" />;
  const { accounts, status } = await listAdminCredentials();
  const roles = await adminAccountRoles();

  const envEmail = (process.env.ADMIN_EMAIL ?? "").trim();
  const needsMigration = status === "no-table";
  const dbDown = status === "error" || status === "no-db";
  const recoveryOn = isRecoveryLoginConfigured();

  const rows: SignInRow[] = accounts.map((a) => ({
    id: a.id,
    email: a.email,
    isOwner: a.id === ADMIN_CREDENTIAL_ID,
    updatedAt: a.updatedAt.toLocaleDateString("en-CA"),
  }));

  return (
    <div className="max-w-2xl space-y-8">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Sign-ins</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The accounts that can open this dashboard. Add as many admins as you
          need — each gets their own email and password.
        </p>
      </header>

      {(needsMigration || dbDown) && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100/90">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {needsMigration ? (
              <>
                The admin sign-in table does not exist in this database yet, so
                admins cannot be saved. Run <code>npm run db:deploy</code>, then
                reload. Sign-in keeps working from the recovery login until
                then.
              </>
            ) : (
              <>
                The database is unreachable, so admins cannot be listed or
                saved right now. Sign-in is falling back to the recovery login.
              </>
            )}
          </span>
        </p>
      )}

      <SignInsManager
        accounts={rows}
        minPasswordLength={MIN_ADMIN_PASSWORD_LENGTH}
        addAction={addAdmin}
        passwordAction={resetAdminPassword}
        emailAction={changeAdminEmail}
        removeAction={removeAdmin}
      />

      <section className="surface-card p-5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">Roles and names</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          <strong className="text-foreground">Owner</strong> can do everything.{" "}
          <strong className="text-foreground">Office</strong> runs the day-to-day{crmOn() ? " (clients, properties, notes)" : ""} but cannot
          open this page{crmOn() ? ", CRM settings, imports or exports" : ""}. The name is what shows in the activity log.
        </p>
        <ul className="mt-4 space-y-4">
          {rows.map((a) => {
            const r = roles[a.id] ?? { role: "owner" as const, name: null };
            return (
              <li key={a.id}>
                <ActionForm action={setRole}>
                  <input type="hidden" name="id" value={a.id} />
                  <p className="mb-1.5 text-sm font-medium">{a.email}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      name="name"
                      defaultValue={r.name ?? ""}
                      placeholder="Display name, e.g. AG"
                      aria-label={`Display name for ${a.email}`}
                      className="h-10 w-full max-w-[220px] rounded-xl border border-surface-border bg-input/80 px-3 text-sm"
                    />
                    <select
                      name="role"
                      defaultValue={r.role}
                      disabled={a.isOwner}
                      aria-label={`Role for ${a.email}`}
                      className="h-10 rounded-xl border border-surface-border bg-input/80 px-3 text-sm disabled:opacity-60"
                    >
                      <option value="owner">Owner</option>
                      <option value="office">Office</option>
                    </select>
                    {a.isOwner && <input type="hidden" name="role" value="owner" />}
                    <SubmitButton className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-surface-border px-4 text-sm font-medium hover:bg-surface">
                      Save
                    </SubmitButton>
                  </div>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="surface-card p-5">
        <div className="flex items-center gap-2">
          <LifeBuoy className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">Locked out? Recovery login</h2>
        </div>
        <div className="mt-3 space-y-2 text-sm text-muted-foreground">
          <p>
            Signing in with <code>ADMIN_EMAIL</code> and{" "}
            <code>ADMIN_PASSWORD</code> from the hosting environment always
            works, even when a password above is forgotten or the database is
            down. Keep both set in Vercel.
          </p>
          <p>
            Recovery login is currently{" "}
            {recoveryOn ? (
              <strong className="text-emerald-300">on</strong>
            ) : (
              <strong className="text-rose-300">
                off — ADMIN_PASSWORD is not set
              </strong>
            )}
            {envEmail ? (
              <>
                {" "}
                for <strong className="text-foreground">{envEmail}</strong>.
              </>
            ) : recoveryOn ? (
              <>
                {" "}
                for any email, because <code>ADMIN_EMAIL</code> is not set. Set
                it so the recovery password alone isn&apos;t enough.
              </>
            ) : (
              "."
            )}
          </p>
          <p>
            From a terminal with <code>DATABASE_URL</code> in{" "}
            <code>.env.local</code>, <code>npm run admin</code> lists, adds,
            resets, and removes these accounts without signing in at all.
          </p>
          <p>
            To force every device to sign in again, rotate{" "}
            <code>ADMIN_SESSION_SECRET</code> in Vercel.
          </p>
        </div>
      </section>

      <section className="surface-card p-5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">Before you add someone</h2>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          A new sign-in starts with Office access:{" "}
          {crmOn()
            ? "they can work in the CRM but cannot open this page, CRM settings, imports or exports. Office sign-ins can still open the older dashboard pages (leads, pricing, site content),"
            : "they can open the day-to-day pages (leads, crews, pricing, site content) but not this one,"}{" "}
          so only add people you trust with those. Make someone
          an Owner above only if they should have the keys to everything, and
          remove people the day they stop needing access.
        </p>
      </section>
    </div>
  );
}

// ---- Server actions --------------------------------------------------------

/**
 * Every action RETURNS its outcome instead of throwing. A thrown server
 * action drops the owner on a Next.js error page, which is the last thing
 * anyone needs while sorting out dashboard access.
 */
async function guard(): Promise<void> {
  await requireRole("ultimate_admin");
}

async function setRole(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  "use server";
  try {
    await guard();
    const role = String(formData.get("role") ?? "") === "office" ? "office" : "owner";
    await setAdminAccountRole(String(formData.get("id") ?? ""), role, String(formData.get("name") ?? ""));
    revalidatePath("/admin/account");
    return { ok: true, message: role === "office" ? "Saved. Office access applies the next time they load a page." : "Saved." };
  } catch (err) {
    return failure(err);
  }
}

function failure(err: unknown): ActionState {
  return {
    ok: false,
    message:
      err instanceof Error ? err.message : "Something went wrong. Try again.",
  };
}

async function addAdmin(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  "use server";
  await guard();
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  try {
    const created = await createAdminAccount(email, password);
    // Least access first: anyone added here starts as Office. The very first
    // account on a fresh database is the owner row and stays an owner.
    let office = false;
    if (created.id !== ADMIN_CREDENTIAL_ID) {
      try {
        await setAdminAccountRole(created.id, "office", "");
        office = true;
      } catch {
        office = false;
      }
    }
    revalidatePath("/admin/account");
    return {
      ok: true,
      message: office
        ? `${created.email} can now sign in with Office access. Change that under Roles and names if they should be an Owner.`
        : `${created.email} can now sign in. Check their role under Roles and names.`,
    };
  } catch (err) {
    return failure(err);
  }
}

async function resetAdminPassword(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  "use server";
  await guard();
  const id = String(formData.get("id") ?? "");
  const password = String(formData.get("password") ?? "");
  try {
    await setAdminAccountPassword(id, password);
    revalidatePath("/admin/account");
    return {
      ok: true,
      message:
        "Password saved. Sessions already open on other devices stay signed in — rotate ADMIN_SESSION_SECRET to end those too.",
    };
  } catch (err) {
    return failure(err);
  }
}

async function changeAdminEmail(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  "use server";
  await guard();
  const id = String(formData.get("id") ?? "");
  const email = String(formData.get("email") ?? "");
  try {
    await setAdminAccountEmail(id, email);
    revalidatePath("/admin/account");
    return { ok: true, message: `Sign-in email is now ${email.trim().toLowerCase()}. Anyone signed in with the old email has to sign in again.` };
  } catch (err) {
    return failure(err);
  }
}

async function removeAdmin(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  "use server";
  await guard();
  const id = String(formData.get("id") ?? "");
  try {
    await deleteAdminAccount(id);
    revalidatePath("/admin/account");
    return { ok: true, message: "Sign-in removed." };
  } catch (err) {
    return failure(err);
  }
}
