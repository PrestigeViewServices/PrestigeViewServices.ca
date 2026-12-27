# Decisions: the ui_v2 foundation (website)

Status: accepted. Scope: how the redesigned site (ui_v2) is built beside the
live one without changing it. Code: `lib/ui-v2.ts`, `middleware.ts`,
`app/(v2)/v2/`, `components/ui2/`, `components/v2/`, `tokens/`, `styles/`.

## 1. New pages live in a parallel tree, served by a rewrite

New pages are files under `app/(v2)/v2/...`. Visitors never see `/v2` in the
address bar. A real address (`/quote`) is rewritten to its new version
(`/v2/quote`) when it is listed in `V2_TWINS` in `lib/ui-v2.ts` and one of
these holds:

- **Preview.** The request carries a valid signed preview cookie.
  `middleware.ts` does this rewrite.
- **On for everyone.** `PVS_UI_V2=on` at build time and the page is marked
  `ready: true`. `next.config.js` does this, with the list from
  `v2SwitchRewrites()` under `beforeFiles`.

Everything else passes through untouched. A direct visit to `/v2/...` without
a valid preview cookie answers 404, switch on or off.

Why a rewrite and not a redirect: links, bookmarks, ads and search results
keep working, and the old page stays in place as the fallback. Why a separate
tree and not `if (v2)` inside each page: the old pages stay byte for byte what
they are, and they stay static. A page that reads a cookie to pick a design
turns dynamic for everyone.

## 2. No code of ours runs for an ordinary visitor

The site takes real leads, so nothing new sits in the path of a normal
request, not even one line that returns early: a future bug there would
break every page.

- `middleware.ts` has two matcher entries: `/v2/:path*`, and the public pages
  **only when the request has the `pvs_ui_v2` cookie** (`has`). Next checks
  the matcher before it calls the middleware, so a request with no cookie to
  `/`, `/quote` or any other page never invokes it. Every response the
  middleware does return carries `x-pvs-ui-v2`; its absence is the proof.
- "On for everyone" is a routing table written when the site is built. It is
  empty unless `PVS_UI_V2` is `on`, and then holds only finished pages.

The site-wide switch is an environment variable, not a database toggle. A
database toggle would need a network call per page view from middleware
(which cannot use Prisma), or a cached value that differs between server
instances; the key-value store that would make it cheap is a new dependency,
and this task allows none. An environment variable is read once per build and
cannot fail at request time. The cost: switching takes a redeploy, and
rolling back is the same step in reverse. There is no admin button that
switches the public site.

`next.config.js` is the lead's file. Until it calls `v2SwitchRewrites()` the
switch does nothing, which is the safe default.

## 3. Failing closed

Nothing in the decision can throw a visitor onto an error page:

- No cookie, not a `/v2` address: the middleware is not called. This is
  every normal visitor.
- Bad, expired or forged cookie: the middleware runs, treats it as no cookie
  and passes the request on. The current page is served (or, with the switch
  on, whatever the routing table says, exactly as for any visitor).
- No signing key configured: no cookie can be valid. Same result.
- Any unexpected error in middleware: the request is passed on (404 for
  `/v2`).
- `next.config.js` cannot load the list: no rewrites, the current site.

## 4. `ready` flag per page

The preview cookie shows every page in `V2_TWINS`. The site-wide switch only
serves pages marked `ready: true`. The stubs ship `ready: false`, so turning
the switch on today changes nothing for customers. In particular the `/quote`
stub has no form, and serving it to the public would lose leads. A page's
owner flips `ready` to `true` in the same change that finishes the page.

## 5. Preview cookie

`/admin/site/preview` (staff sign-in required) has two buttons that post to
`/api/admin/ui-v2-preview`:

- `pvs_ui_v2`: HttpOnly, `<expiry>.<HMAC-SHA256>`, signed with the existing
  admin session secret (`ADMIN_SESSION_SECRET`, else `ADMIN_PASSWORD`) over
  `pvs-ui-v2.<expiry>`. The prefix differs from the staff session cookie's,
  so one can never be used as the other. 30 days. Verified in middleware
  with Web Crypto.
- `pvs_ui_v2_badge=1`: not signed, readable by the page. It only tells the
  Preview badge to show. It grants nothing: without the signed cookie the
  new pages are never served, so the badge has nothing to show on.

The badge's Exit button posts to `/api/ui-v2/exit`, which clears both cookies.
That route needs no sign-in: it can only remove a preview.

Pages served because of the preview cookie carry `Cache-Control: private,
no-store` and `X-Robots-Tag: noindex, nofollow`.

## 6. Search engines

While the switch is off, the new layout sets `robots: noindex, nofollow`
(`v2Robots()`), `/v2` addresses answer 404 to crawlers, and neither
`app/sitemap.ts` nor `app/robots.ts` mentions `/v2` (a test checks this).
When the switch is on, new pages are indexable at their real addresses and
each sets `alternates.canonical` to its real address. The kit gallery is
never indexed.

## 7. One root layout, one small change to the old chrome

`app/layout.tsx` is unchanged. The old header, footer, pop-up and sticky bar
already sat inside `HideOnAdmin` (`components/site-chrome.tsx`); that
component now also steps aside when the route is in the `(v2)` group, read
with `useSelectedLayoutSegments()`.

Why segments and not the address: under a rewrite the server prerenders the
page as `/v2/quote` while the browser's address is `/quote`. The route
segments are the same on both sides, so server and browser agree.

Splitting into two root layouts was rejected: it moves every existing page
and collides with every other branch.

Known limits, accepted:

- The new header and footer render inside the root `<main id="main">`. They
  carry `role="banner"` and `role="contentinfo"` by hand. The skip link
  lands above the new header.
- The old chrome is not in the HTML of a new page, but its data still rides
  in the page's server payload, unused. Correct, slightly heavier, and gone
  when the old design is retired.
- Analytics and consent scripts load on new pages exactly as on old ones.

## 8. Tokens, and why globals.css is not touched

`tokens/pvs-tokens.json` is a byte-for-byte copy of the shared file (a test
pins its sha256). One pure function (`tokenCssVars` in `lib/pvs-tokens.ts`)
turns it into `--pvs-*` variables, used two ways:

- `tailwind.config.ts` adds them to `:root` through Tailwind's base layer, so
  they are in the main stylesheet on every page. Variables only: nothing
  changes until a rule uses one.
- `scripts/gen-pvs-tokens.ts` writes the same list to `styles/pvs-tokens.css`,
  a plain file for reading and for comparing with the app. A test checks the
  two are the same list.

Every rule that changes how something looks is in `styles/pvs-v2.css`, scoped
to `[data-ui="v2"]`, and imported only by `app/(v2)/v2/layout.tsx`. No
existing page loads it.

The brief asked for an `@import` of the token file in `app/globals.css`. That
was built first and measured: Next keeps CSS files under 100 KB where it can,
the main stylesheet is already 127 KB, so the import became a second
stylesheet and a second `<link>` in the HTML of every live page. Going
through Tailwind keeps the variables global with no new file and no new tag,
and leaves `app/globals.css` identical to main.

Tailwind gets additive `pvs` keys; no existing key changed.

## 9. What the preview costs a preview device

A device that holds the cookie (staff) runs the middleware on every public
page: one HMAC check. Its pages are sent with `no-store`. Nobody else pays
anything.

## 10. What changed for a visitor with ui_v2 off

Measured against main with a production build: see the "Proof" section of
`docs/V2-ARCHITECTURE.md`.
