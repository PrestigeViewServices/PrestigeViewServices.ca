import Link from "next/link";
import { Lock } from "lucide-react";
import { adminBtn } from "@/components/admin/page-header";
import { saveClientAction } from "@/app/admin/crm/actions";
import { CONTACT_PREFS, LEAD_SOURCES } from "@/lib/crm/client-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { PropertyFields } from "./property-fields";
import { hint, input, label, textarea } from "./styles";

export type ClientFormValues = {
  id?: string;
  kind: string;
  firstName: string;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  tags: string[];
  leadSource: string | null;
  contactPref: string | null;
  emailMarketingOk: boolean;
  billingStreet: string | null;
  billingStreet2: string | null;
  billingCity: string | null;
  billingRegion: string | null;
  billingPostalCode: string | null;
  notes: string | null;
};

/**
 * Create / edit form for a client. `locked` = this client came from Jobber
 * and Jobber still owns clients, so the fields Jobber owns are shown but
 * cannot be changed here (they would be overwritten by the next import).
 */
export function ClientForm({ client, locked = false }: { client?: ClientFormValues; locked?: boolean }) {
  const c = client;
  const ro = locked ? { readOnly: true, "aria-readonly": true as const, tabIndex: -1 } : {};
  const roCls = locked ? " cursor-not-allowed opacity-60" : "";
  const isNew = !c?.id;

  return (
    <ActionForm action={saveClientAction} className="space-y-6">
      {c?.id && <input type="hidden" name="id" value={c.id} />}

      {locked && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3 text-[12.5px] text-amber-100/90">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Name, phone, email and billing address come from Jobber and are refreshed by the import. Change them in
          Jobber. Everything else on this page is yours to edit here.
        </p>
      )}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="kind">Type</label>
          {locked ? (
            <>
              <input type="hidden" name="kind" value={c?.kind ?? "residential"} />
              <input className={input + roCls} value={c?.kind === "commercial" ? "Commercial" : "Residential"} readOnly tabIndex={-1} />
            </>
          ) : (
            <select id="kind" name="kind" defaultValue={c?.kind ?? "residential"} className={input}>
              <option value="residential">Residential</option>
              <option value="commercial">Commercial</option>
            </select>
          )}
        </div>
        <div>
          <label className={label} htmlFor="status">Status</label>
          {c?.status === "archived" ? (
            <input className={input + " cursor-not-allowed opacity-60"} value="Archived" readOnly tabIndex={-1} />
          ) : (
            <select id="status" name="status" defaultValue={c?.status ?? "active"} className={input}>
              <option value="active">Active client</option>
              <option value="lead">Lead (no work yet)</option>
            </select>
          )}
        </div>
        <div>
          <label className={label} htmlFor="firstName">First name</label>
          <input id="firstName" name="firstName" defaultValue={c?.firstName ?? ""} className={input + roCls} autoComplete="off" {...ro} />
        </div>
        <div>
          <label className={label} htmlFor="lastName">Last name</label>
          <input id="lastName" name="lastName" defaultValue={c?.lastName ?? ""} className={input + roCls} autoComplete="off" {...ro} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="companyName">Company (commercial clients)</label>
          <input id="companyName" name="companyName" defaultValue={c?.companyName ?? ""} className={input + roCls} autoComplete="off" {...ro} />
        </div>
        <div>
          <label className={label} htmlFor="phone">Phone</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={c?.phone ?? ""} className={input + roCls} autoComplete="off" {...ro} />
        </div>
        <div>
          <label className={label} htmlFor="email">Email</label>
          <input id="email" name="email" type="email" inputMode="email" defaultValue={c?.email ?? ""} className={input + roCls} autoComplete="off" {...ro} />
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="leadSource">Lead source</label>
          <input id="leadSource" name="leadSource" list="lead-sources" defaultValue={c?.leadSource ?? ""} className={input} placeholder="How did they find us?" />
          <datalist id="lead-sources">
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label className={label} htmlFor="contactPref">Preferred contact</label>
          <select id="contactPref" name="contactPref" defaultValue={c?.contactPref ?? ""} className={input}>
            <option value="">No preference</option>
            {CONTACT_PREFS.map((p) => (
              <option key={p} value={p}>
                {p === "sms" ? "Text" : p === "email" ? "Email" : "Phone call"}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="tags">Tags</label>
          <input id="tags" name="tags" defaultValue={(c?.tags ?? []).join(", ")} className={input} placeholder="weekly mow, corner lot, dog" />
          <p className={hint}>Separate with commas.</p>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-slate-300 sm:col-span-2">
          <input type="checkbox" name="emailMarketingOk" defaultChecked={c?.emailMarketingOk ?? true} className="h-4 w-4 rounded border-white/20 bg-[#0A0E18]" />
          OK to send marketing emails (seasonal offers, newsletters)
        </label>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-[13px] font-semibold text-slate-200">Billing address</legend>
        <div className="grid gap-4 sm:grid-cols-6">
          <div className="sm:col-span-4">
            <label className={label} htmlFor="billingStreet">Street</label>
            <input id="billingStreet" name="billingStreet" defaultValue={c?.billingStreet ?? ""} className={input + roCls} {...ro} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="billingStreet2">Unit</label>
            <input id="billingStreet2" name="billingStreet2" defaultValue={c?.billingStreet2 ?? ""} className={input + roCls} {...ro} />
          </div>
          <div className="sm:col-span-3">
            <label className={label} htmlFor="billingCity">Town</label>
            <input id="billingCity" name="billingCity" defaultValue={c?.billingCity ?? ""} className={input + roCls} {...ro} />
          </div>
          <div className="sm:col-span-1">
            <label className={label} htmlFor="billingRegion">Prov.</label>
            <input id="billingRegion" name="billingRegion" defaultValue={c?.billingRegion ?? (isNew ? "ON" : "")} className={input + roCls} {...ro} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="billingPostalCode">Postal code</label>
            <input id="billingPostalCode" name="billingPostalCode" defaultValue={c?.billingPostalCode ?? ""} className={input + roCls} {...ro} />
          </div>
        </div>
        <p className={hint}>Leave blank when it is the same as the service address.</p>
      </fieldset>

      {isNew && (
        <fieldset>
          <legend className="mb-1 text-[13px] font-semibold text-slate-200">First property</legend>
          <p className="mb-3 text-[12px] text-slate-500">Optional. You can add more properties after saving.</p>
          <PropertyFields optional />
        </fieldset>
      )}

      <div>
        <label className={label} htmlFor="notes">General notes</label>
        <textarea id="notes" name="notes" rows={3} defaultValue={c?.notes ?? ""} className={textarea} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton className={adminBtn.primary}>{isNew ? "Create client" : "Save changes"}</SubmitButton>
        <Link href={c?.id ? `/admin/crm/clients/${c.id}` : "/admin/crm/clients"} className={adminBtn.secondary}>
          Cancel
        </Link>
      </div>
    </ActionForm>
  );
}
