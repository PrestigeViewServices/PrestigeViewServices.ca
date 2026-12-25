import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel } from "@/components/admin/page-header";
import { ClientForm } from "@/components/admin/crm/client-form";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "New client" };

export default async function NewClientPage() {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const onJobber = (await moduleSource(db, "clients")) === "jobber";
  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/admin/crm/clients" className="inline-flex items-center gap-1 text-[13px] text-slate-400 hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Clients
      </Link>
      <PageHeader title="New client" />
      {onJobber && (
        <p className="rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3 text-[12.5px] text-amber-100/90">
          Clients are still run from Jobber. A client added here will not appear in Jobber, so add them there too if you
          need to quote or invoice them before the switch.
        </p>
      )}
      <Panel>
        <ClientForm />
      </Panel>
    </div>
  );
}
