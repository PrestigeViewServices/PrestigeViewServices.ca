import type { OwnerNotification } from "@/lib/notify";
import type { PublicRequestInput } from "./quote-shared";

export type { PublicRequestInput };

/**
 * The owner alert for a website request that could NOT be saved to the CRM
 * (database down or not set up). It carries the whole request, because this
 * message is then the only copy of the lead: the subject says so, and the
 * text leads with how to reach the person.
 *
 * `why` is a short technical word for the log line at the bottom (an error
 * name, never a message with data in it).
 */
export function unsavedLeadNotice(input: PublicRequestInput, why: string): OwnerNotification {
  const name = [input.firstName, input.lastName].filter(Boolean).join(" ");
  const where = [input.streetAddress, input.city, input.postalCode].filter(Boolean).join(", ");
  const wants = input.services.join(", ") || "not specified";
  const reach = input.phone || input.email || "no contact left";
  return {
    kind: "lead",
    subject: `NOT SAVED, call them: website request from ${name}`,
    text: [
      "This request came in on the website but could NOT be saved to the CRM.",
      "This message is the only copy. Call or write to them, then add the request by hand.",
      "",
      `Name: ${name}`,
      input.phone ? `Phone: ${input.phone}${input.smsOk ? " (texts OK)" : ""}` : null,
      input.email ? `Email: ${input.email}` : null,
      where ? `Where: ${where}` : null,
      `Asked for: ${wants}`,
      input.details ? `\n${input.details}` : null,
      "",
      `Why it was not saved: ${why}.`,
    ]
      .filter((l) => l !== null)
      .join("\n"),
    sms: `PVS: website request NOT SAVED. ${name}, ${reach}. Wants: ${wants}. Call them.`.slice(0, 320),
    replyTo: input.email || undefined,
  };
}
