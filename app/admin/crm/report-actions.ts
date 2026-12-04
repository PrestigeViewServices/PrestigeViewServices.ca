"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { parseMoney } from "@/lib/crm/invoice-shared";
import { saveMonthSpend } from "@/lib/crm/reports";
import type { FormState } from "./actions";

/**
 * The reports page only reads, with one exception: the owner types in what
 * was spent on marketing each month, so the lead source table can show what
 * each dollar brought back. Owner only, like the page.
 */

const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

export async function saveSpendAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const db = getDb();
    if (!db) throw new Error("The database is not configured");
    const month = s(fd, "month");
    const amounts: Record<string, number> = {};
    for (let i = 0; i < 40; i++) {
      const source = s(fd, `source_${i}`).slice(0, 80);
      const raw = s(fd, `amount_${i}`);
      if (!source || !raw) continue;
      const cents = parseMoney(raw);
      if (cents == null) return { ok: false, message: `${source}: enter an amount like 250 or 250.00` };
      if (cents > 0) amounts[source] = (amounts[source] ?? 0) + cents;
    }
    await saveMonthSpend(db, actor.name, month, amounts);
    await logCrm(db, actor, { entityType: "CrmSetting", entityId: "reports.spend" }, "updated", `Marketing spend for ${month} changed`);
    revalidatePath("/admin/crm/reports");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
  }
}
