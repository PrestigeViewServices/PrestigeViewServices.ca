import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import {
  UI_V2_COOKIE,
  V2_TWINS,
  isUiV2SwitchOn,
  previewSecret,
  verifyPreviewToken,
} from "@/lib/ui-v2";

export const dynamic = "force-dynamic";

export const metadata = { title: "New design preview" };

/**
 * The private preview of the new design.
 *
 * Two buttons, and they only change THIS browser: "Preview the new design on
 * this device" and "Back to the current design". Customers keep seeing the
 * current site either way. Switching the new design on for everyone is a
 * deployment setting (PVS_UI_V2), explained at the bottom of the page.
 */
export default async function NewDesignPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireRole(["ultimate_admin", "super_admin", "admin"]);

  const [{ error }, store] = await Promise.all([searchParams, cookies()]);
  const previewing = await verifyPreviewToken(
    store.get(UI_V2_COOKIE)?.value,
    previewSecret()
  );
  const everyone = isUiV2SwitchOn();
  const pages = Object.entries(V2_TWINS);

  return (
    <div className="max-w-2xl space-y-8">
      <header>
        <Link
          href="/admin/site"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Site Modifications
        </Link>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">New design preview</h1>
        <p className="mt-1.5 text-muted-foreground">
          See the new website design on this phone or computer before anyone
          else does. Customers keep seeing the current site.
        </p>
      </header>

      {error === "no-key" ? (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
          The preview could not be turned on: the site has no sign-in key set
          (ADMIN_SESSION_SECRET). Nothing was changed.
        </p>
      ) : null}

      <section className="rounded-2xl border border-surface-border bg-surface p-6">
        <h2 className="text-lg font-semibold">This device</h2>
        <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
          {previewing
            ? "Showing the NEW design. Open the site as usual: the pages listed below show their new version."
            : "Showing the current design, the same as every customer."}
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <form method="post" action="/api/admin/ui-v2-preview">
            <input type="hidden" name="mode" value="on" />
            <button
              type="submit"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-gradient-primary px-6 text-sm font-semibold text-white hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
            >
              Preview the new design on this device
            </button>
          </form>
          <form method="post" action="/api/admin/ui-v2-preview">
            <input type="hidden" name="mode" value="off" />
            <button
              type="submit"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-surface-border px-6 text-sm font-semibold text-foreground hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
            >
              Back to the current design
            </button>
          </form>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          The preview stays on for 30 days on this device, or until you press
          Back to the current design. While it is on, a small Preview badge
          sits in the corner of every new page, with an Exit button.
        </p>
      </section>

      <section className="rounded-2xl border border-surface-border bg-surface p-6">
        <h2 className="text-lg font-semibold">Pages with a new version</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Every other page still shows the current design, in the preview too.
        </p>
        <ul className="mt-4 divide-y divide-surface-border text-sm">
          {pages.map(([path, twin]) => (
            <li key={path} className="flex items-center justify-between gap-4 py-3">
              <code className="text-foreground">{path}</code>
              <span className={twin.ready ? "text-emerald-300" : "text-amber-300"}>
                {twin.ready ? "Finished" : "Still being built"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-surface-border bg-surface p-6">
        <h2 className="text-lg font-semibold">Everyone else</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {everyone
            ? "The new design is switched ON for everyone. Visitors get the new version of every page marked Finished above."
            : "The new design is OFF for everyone. Visitors see the current site only."}
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          To switch it on for everyone: in Vercel, open the project, then
          Settings, then Environment Variables, add{" "}
          <code className="rounded bg-background px-1.5 py-0.5 text-xs">PVS_UI_V2</code>{" "}
          with the value{" "}
          <code className="rounded bg-background px-1.5 py-0.5 text-xs">on</code>{" "}
          for Production, and redeploy. To switch it back off, remove the
          variable (or set it to off) and redeploy. Pages marked Still being
          built keep showing the current design even when it is on.
        </p>
      </section>
    </div>
  );
}
