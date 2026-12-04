import { REQUEST_SOURCES, REQUEST_SOURCE_LABEL, SERVICE_OPTIONS } from "@/lib/crm/quote-shared";
import { oneLineAddress } from "@/lib/crm/format";
import { hint, input, label, textarea } from "./styles";

type Initial = {
  title: string;
  details: string | null;
  services: string[];
  source: string;
  propertyId: string | null;
  assignedEmail: string | null;
  /** "YYYY-MM-DDTHH:mm" in Toronto time. */
  assessmentAt: string;
};

/** The fields a request shares between "new" and "edit". Lives inside an ActionForm. */
export function RequestFields({
  initial,
  properties,
  staff,
}: {
  initial?: Initial;
  properties: { id: string; streetAddress: string; street2: string | null; city: string }[];
  staff: { email: string; name: string }[];
}) {
  const picked = new Set(initial?.services ?? []);
  const sources = initial && !REQUEST_SOURCES.includes(initial.source as (typeof REQUEST_SOURCES)[number]) ? [...REQUEST_SOURCES, initial.source] : REQUEST_SOURCES;
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="rq-title" className={label}>What they want, in a few words</label>
        <input id="rq-title" name="title" required maxLength={140} defaultValue={initial?.title ?? ""} placeholder="Weekly mowing and a spring cleanup" className={input} />
      </div>

      <fieldset>
        <legend className={label}>Services they asked about</legend>
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {SERVICE_OPTIONS.map((sv) => (
            <label key={sv} className="flex min-h-9 items-center gap-2 text-[13.5px] text-slate-200">
              <input type="checkbox" name="services" value={sv} defaultChecked={picked.has(sv)} className="h-4 w-4 accent-blue-500" />
              {sv}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="rq-details" className={label}>Details</label>
        <textarea id="rq-details" name="details" rows={4} maxLength={4000} defaultValue={initial?.details ?? ""} placeholder="Lot size, gate, timing, anything they said on the call" className={textarea} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {properties.length > 0 && (
          <div>
            <label htmlFor="rq-property" className={label}>Property</label>
            <select id="rq-property" name="propertyId" defaultValue={initial?.propertyId ?? (properties.length === 1 ? properties[0].id : "")} className={input}>
              <option value="">Not set</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{oneLineAddress(p)}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="rq-source" className={label}>How it came in</label>
          <select id="rq-source" name="source" defaultValue={initial?.source ?? "phone"} className={input}>
            {sources.map((sv) => (
              <option key={sv} value={sv}>{REQUEST_SOURCE_LABEL[sv] ?? sv}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rq-assigned" className={label}>Assigned to</label>
          <select id="rq-assigned" name="assignedEmail" defaultValue={initial?.assignedEmail ?? ""} className={input}>
            <option value="">Nobody yet</option>
            {staff.map((p) => (
              <option key={p.email} value={p.email}>{p.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rq-assess" className={label}>On-site assessment</label>
          <input id="rq-assess" name="assessmentAt" type="datetime-local" defaultValue={initial?.assessmentAt ?? ""} className={input} />
          <p className={hint}>Leave empty if you can quote without a visit.</p>
        </div>
      </div>
    </div>
  );
}
