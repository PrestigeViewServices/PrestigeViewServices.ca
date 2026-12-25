import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageHeader, Panel } from "@/components/admin/page-header";
import { CsvImport } from "@/components/admin/crm/csv-import";
import { OwnerOnly } from "@/components/admin/crm/owner-only";
import { getCrmActor, requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import clients" };

export default async function ImportClientsPage() {
  await requireCrm();
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return <OwnerOnly what="Importing clients" />;
  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/admin/crm/clients" className="inline-flex items-center gap-1 text-[13px] text-slate-400 hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Clients
      </Link>
      <PageHeader title="Import clients from a CSV" description="For a spreadsheet of clients. To bring everything over from Jobber, use the Jobber import in CRM Settings instead." />
      <Panel>
        <CsvImport />
      </Panel>
      <Panel title="Column names it understands">
        <p className="text-[13px] leading-relaxed text-slate-400">
          First name, Last name, Company, Email, Phone, Tags, Lead source, Street, Unit, City, Province, Postal code, Billing street, Billing city,
          Billing postal code, Pets, Access notes. Jobber's export names (Service Street 1, Main Phone #s, E-mails and so on) work as they are.
          One row per property: repeat the client's name and email on each row and they are grouped into one client.
        </p>
      </Panel>
    </div>
  );
}
