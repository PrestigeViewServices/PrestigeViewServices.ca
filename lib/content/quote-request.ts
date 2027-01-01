import { getService } from "@/lib/content/services";
import { serviceAreas } from "@/lib/content/service-areas";

/**
 * What the visitor was looking at when they pressed a quote button, read from
 * /quote?service=window-cleaning&area=petawawa.
 *
 * The request form is Aurora's signed page in a frame. Anything added to its
 * address is refused (403), and it does not listen to this site, so the
 * service cannot be ticked for the visitor. /quote names it above the form
 * instead, and says where it goes.
 */

/**
 * The boxes on the Aurora form, and the services each one covers. Change this
 * when the form's first question is changed in Aurora.
 */
const FORM_BOXES: Record<string, string[]> = {
  "Snow Removal": ["snow-removal", "seasonal-snow-contract", "walkway-clearing"],
  "Lawn Mowing & Lawn Care": ["lawn-mowing", "aeration", "dethatching", "overseeding"],
  "Gutter Cleaning": ["gutter-cleaning"],
};

export type QuoteRequest = {
  service: string;
  area?: string;
  /** The box to tick, or undefined when the form has none for this service. */
  box?: string;
};

type Param = string | string[] | undefined;
const one = (v: Param) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Null for a missing or unknown service: nothing from the address is echoed. */
export function quoteRequestFrom(params: { service?: Param; area?: Param }): QuoteRequest | null {
  const service = getService(one(params.service));
  if (!service) return null;
  return {
    service: service.name,
    area: serviceAreas.find((a) => a.slug === one(params.area))?.name,
    box: Object.keys(FORM_BOXES).find((b) => FORM_BOXES[b].includes(service.slug)),
  };
}
