import type { PrismaClient } from "@prisma/client";
import { siteOrigin } from "@/lib/crm/links";
import type { PublicRequestInput } from "@/lib/crm/quote-shared";
import type { LeadDivision } from "@/lib/lead-schema";

/**
 * Puts what a customer sends through the site into the Leads Inbox
 * (/admin/leads). Used while the CRM is switched off, so a request made on
 * the website form, on an old client page or on an old quote link still
 * lands where the owner looks every day.
 */

/** "Lawn mowing" to "lawn-mowing", the form the Leads Inbox shows as a chip. */
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function divisionOf(services: string[]): LeadDivision | null {
  for (const s of services) {
    if (/snow/i.test(s)) return "SNOWLAND";
    if (/lawn|cleanup|aeration|interlock|landscap|hedge/i.test(s)) return "LAWNPROS";
    if (/window|gutter|washing/i.test(s)) return "CLEARVIEW";
  }
  return null;
}

export type WebsiteLead = { id: string; link: string };

/** Opens the inbox on this one person: by phone when there is one, else by email. */
const linkTo = (phone: string, email: string) => `${siteOrigin()}/admin/leads?q=${encodeURIComponent(phone || email)}`;

/** The website's own request form. */
export async function saveRequestAsLead(db: PrismaClient, input: PublicRequestInput): Promise<WebsiteLead> {
  const lead = await db.lead.create({
    data: {
      name: [input.firstName, input.lastName].filter(Boolean).join(" "),
      email: input.email,
      phone: input.phone,
      propertyAddress: [input.streetAddress, input.city, input.postalCode].filter(Boolean).join(", ") || null,
      division: divisionOf(input.services),
      serviceSlugs: input.services.map(slug),
      message: [input.services.length ? `Asked for: ${input.services.join(", ")}` : null, input.details || null, input.smsOk ? "They ticked the box to say texts are OK." : null].filter(Boolean).join("\n\n") || null,
      source: "PUBLIC_FORM",
    },
    select: { id: true },
  });
  return { id: lead.id, link: linkTo(input.phone, input.email) };
}

/** A customer already on file, writing from a private link they were sent. */
export async function saveClientLead(
  db: PrismaClient,
  customerId: string,
  about: { message: string; services?: string[]; propertyId?: string | null; estimateCents?: number }
): Promise<WebsiteLead & { reach: string }> {
  const c = await db.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: { firstName: true, lastName: true, companyName: true, email: true, phone: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, city: true } } },
  });
  const p = c.properties.find((x) => x.id === about.propertyId) ?? c.properties[0];
  const services = about.services ?? [];
  const email = c.email ?? "";
  const phone = c.phone ?? "";
  const lead = await db.lead.create({
    data: {
      customerId,
      name: [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.companyName || "Existing client",
      email,
      phone,
      propertyAddress: p ? [p.streetAddress, p.city].filter(Boolean).join(", ") : null,
      division: divisionOf(services),
      serviceSlugs: services.map(slug),
      message: about.message.slice(0, 5000),
      source: "PORTAL",
      estimateCents: about.estimateCents ?? null,
    },
    select: { id: true },
  });
  return { id: lead.id, link: linkTo(phone, email), reach: [phone && `Phone: ${phone}`, email && `Email: ${email}`].filter(Boolean).join("\n") || "No phone or email on file." };
}
