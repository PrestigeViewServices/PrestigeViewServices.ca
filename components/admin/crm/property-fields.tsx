import { hint, input, label, textarea } from "./styles";
import { PinFields } from "./pin-fields";

export type PropertyValues = {
  label: string | null;
  streetAddress: string;
  street2: string | null;
  city: string;
  region: string;
  postalCode: string | null;
  gateCode: string | null;
  petNotes: string | null;
  accessNotes: string | null;
  notes: string | null;
  lat: number | null;
  lng: number | null;
  geocodeSource: string | null;
};

/** The inputs for one property. `locked` = address owned by Jobber. */
export function PropertyFields({
  property: p,
  locked = false,
  optional = false,
  idPrefix = "p",
}: {
  property?: PropertyValues;
  locked?: boolean;
  optional?: boolean;
  idPrefix?: string;
}) {
  const ro = locked ? { readOnly: true, tabIndex: -1 } : {};
  const roCls = locked ? " cursor-not-allowed opacity-60" : "";
  const id = (n: string) => `${idPrefix}-${n}`;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-6">
        <div className="sm:col-span-4">
          <label className={label} htmlFor={id("street")}>Street address</label>
          <input id={id("street")} name="streetAddress" defaultValue={p?.streetAddress ?? ""} required={!optional} className={input + roCls} placeholder="123 Maple St" autoComplete="off" {...ro} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor={id("street2")}>Unit</label>
          <input id={id("street2")} name="street2" defaultValue={p?.street2 ?? ""} className={input + roCls} {...ro} />
        </div>
        <div className="sm:col-span-3">
          <label className={label} htmlFor={id("city")}>Town</label>
          <input id={id("city")} name="city" list="crm-towns" defaultValue={p?.city ?? ""} required={!optional} className={input + roCls} placeholder="Petawawa" {...ro} />
          <datalist id="crm-towns">
            <option value="Petawawa" />
            <option value="Pembroke" />
            <option value="Deep River" />
            <option value="Chalk River" />
            <option value="Laurentian Valley" />
          </datalist>
        </div>
        <div className="sm:col-span-1">
          <label className={label} htmlFor={id("region")}>Prov.</label>
          <input id={id("region")} name="region" defaultValue={p?.region ?? "ON"} className={input + roCls} {...ro} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor={id("postal")}>Postal code</label>
          <input id={id("postal")} name="postalCode" defaultValue={p?.postalCode ?? ""} className={input + roCls} {...ro} />
        </div>
        <div className="sm:col-span-3">
          <label className={label} htmlFor={id("label")}>Label</label>
          <input id={id("label")} name="label" defaultValue={p?.label ?? ""} className={input} placeholder="Home, Rental, Cottage" />
        </div>
        <div className="sm:col-span-3">
          <label className={label} htmlFor={id("gate")}>Gate or door code</label>
          <input id={id("gate")} name="gateCode" defaultValue={p?.gateCode ?? ""} className={input} autoComplete="off" />
        </div>
        <div className="sm:col-span-6">
          <label className={label} htmlFor={id("pets")}>Pets</label>
          <input id={id("pets")} name="petNotes" defaultValue={p?.petNotes ?? ""} className={input} placeholder="Two dogs, usually in the back yard" />
        </div>
        <div className="sm:col-span-6">
          <label className={label} htmlFor={id("access")}>Access notes for the crew</label>
          <textarea id={id("access")} name="accessNotes" rows={2} defaultValue={p?.accessNotes ?? ""} className={textarea} placeholder="Park on the street. Gate latch sticks. Do not blow clippings toward the pool." />
        </div>
      </div>
      <PinFields lat={p?.lat ?? null} lng={p?.lng ?? null} source={p?.geocodeSource ?? null} idPrefix={idPrefix} />
      {!p && <p className={hint}>The map pin is found automatically for addresses in Petawawa, Pembroke, Deep River and Chalk River.</p>}
    </div>
  );
}
