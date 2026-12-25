import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel } from "@/components/admin/page-header";
import { ClientForm } from "@/components/admin/crm/client-form";
import { clientName } from "@/lib/crm/client-shared";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit client" };

export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const client = await db.customer.findUnique({ where: { id } });
  if (!client) notFound();
  const locked = (await moduleSource(db, "clients")) === "jobber" && !!client.jobberClientId;
  return (
    <div className="max-w-3xl space-y-5">
      <Link href={`/admin/crm/clients/${id}`} className="inline-flex items-center gap-1 text-[13px] text-slate-400 hover:text-white">
        <ChevronLeft className="h-4 w-4" /> {clientName(client)}
      </Link>
      <PageHeader title="Edit client" />
      <Panel>
        <ClientForm client={client} locked={locked} />
      </Panel>
    </div>
  );
}
