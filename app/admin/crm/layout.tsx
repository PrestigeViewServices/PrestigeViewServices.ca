import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { crmOn } from "@/lib/crm/enabled";

/**
 * While the CRM is switched off (lib/crm/enabled.ts), every page under
 * /admin/crm sends a signed-in person to the Command Center, so old links,
 * bookmarks and old notifications still land somewhere useful. A signed-out
 * visitor gets the same login screen as before, drawn by the layout above.
 */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) return children;
  if (!crmOn()) redirect("/admin");
  return children;
}
