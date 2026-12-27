/**
 * The one switch for the CRM.
 *
 * AG, the owner, asked in December 2026 to "remove the crm side of things
 * from the app and website". It is hidden and stopped, not deleted: every
 * page, table and record is still here.
 *
 * To bring it all back, change `false` to `true` on the line below and
 * deploy. Before you do, read "Bringing it back" in
 * docs/decisions/crm-removal.md: messages that were already waiting in the
 * outbox go out on the next daily run.
 *
 * No server-only imports here, so the menu (a client component) can read it.
 */
export const CRM_ENABLED: boolean = false;

let forced: boolean | null = null;

/** Is the CRM on? Everything asks this. */
export function crmOn(): boolean {
  return forced ?? CRM_ENABLED;
}

/** For tests only, so the CRM's own tests keep running while it is off. Nothing in app, components or lib calls it. */
export function setCrmForTests(on: boolean | null): void {
  forced = on;
}

/** What a staff member is told if they reach something that was part of the CRM. */
export const CRM_OFF_MESSAGE = "The CRM is switched off. Nothing was changed or sent.";

/** An address inside the CRM's own pages (/admin/crm and below). */
export function isCrmPath(href: string | null | undefined): boolean {
  return !!href && /(?:^|\/\/[^/]+)\/admin\/crm(?:[/?#]|$)/.test(href);
}
