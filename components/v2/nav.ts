/**
 * The new header's menu. At most FIVE items, and the quote button is not one
 * of them (it stands alone, see QuoteButton). Links use the REAL addresses:
 * middleware serves the new version of a page when it has one.
 */
export type V2NavItem = { href: string; label: string };

export const V2_NAV: readonly V2NavItem[] = [
  { href: "/services", label: "Services" },
  { href: "/winter-packages", label: "Snow removal" },
  { href: "/our-work", label: "Our work" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

export const V2_NAV_MAX = 5;
