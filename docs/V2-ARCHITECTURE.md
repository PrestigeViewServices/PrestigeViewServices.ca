# ui_v2 on the website: how it is built

The redesign ships beside the live site and is off for every visitor.
Decisions and reasons: `docs/decisions/web-foundation.md`.

## Who owns what

| Path | Owner | Notes |
| --- | --- | --- |
| `tokens/pvs-tokens.json` | lead | Shared with the app. Byte-for-byte copy. Do not edit here. |
| `styles/pvs-tokens.css` | generated | `npx tsx scripts/gen-pvs-tokens.ts`. The site gets the same variables through `tailwind.config.ts`. |
| `styles/pvs-v2.css` | foundation | Every rule scoped to `[data-ui="v2"]`. Loaded by the new layout only. |
| `lib/ui-v2.ts` | foundation | Twin list and the serve decision. Page owners add one line to `V2_TWINS`. |
| `middleware.ts` | foundation | Preview only. Runs only for `/v2` and for requests with the preview cookie. Do not add logic here. |
| `components/ui2/` | foundation | The interaction kit. Use it, do not copy it. |
| `components/v2/` | page agents | Header, Footer, QuoteButton, PreviewBadge, `nav.ts`. |
| `components/photos/` | photos agent | Empty for now. |
| `app/(v2)/v2/layout.tsx` | page agents | New chrome. Keep it static. |
| `app/(v2)/v2/page.tsx` | home agent | Stub. Replace. |
| `app/(v2)/v2/quote/page.tsx` | quote agent | Stub with no form. Replace. |
| `app/(v2)/v2/kit/` | foundation | Kit gallery. Preview only. |
| `app/admin/site/preview/` | foundation | Turn the preview on and off. |
| Everything else under `app/`, `components/`, `lib/` | v1 | Do not change. |

Shared files (`app/layout.tsx`, `app/globals.css`, `tailwind.config.ts`,
`next.config.js`, `middleware.ts`, `package.json`) belong to the lead.

## How a page is served

An ordinary visitor (no preview cookie, `PVS_UI_V2` not `on`):

1. Asks for `/quote`.
2. No middleware runs: its matcher needs the `pvs_ui_v2` cookie or a `/v2`
   address. There are no rewrites. The current page is served, as on main.

A preview device (signed cookie from `/admin/site/preview`):

1. Asks for `/quote`. The cookie is there, so `middleware.ts` runs and asks
   `resolveUiV2` in `lib/ui-v2.ts`.
2. The signature is good and `/quote` is in `V2_TWINS`: the request is
   rewritten to `/v2/quote`. The address bar still says `/quote`. The
   response is `no-store` and carries `x-pvs-ui-v2: preview`.
3. A forged or expired cookie, or an address with no twin: passed on
   untouched (`x-pvs-ui-v2: pass`).

Everyone, once `PVS_UI_V2=on` at build time:

1. `next.config.js` holds one rewrite per twin marked `ready: true`
   (`v2SwitchRewrites()` in `lib/ui-v2.ts`, under `beforeFiles`).
2. `/quote` is served by `/v2/quote` straight from the routing table. Still
   no middleware.

`/v2/...` typed directly always goes through the middleware and answers 404
without a valid preview cookie.

Never previewed or switched: `/admin`, `/api`, `/account`, `/crew`,
`/portal`, `/q/`, `/v/`, `/pay/`, `/hub/`, `/_next/`, and any address whose
last part has a dot (`/sitemap.xml`, `/robots.txt`, images, icons).

## Add a new version of a page

1. Create `app/(v2)/v2/<same path>/page.tsx`. Build it from `components/ui2`.
2. In it, set `alternates: { canonical: "<the real address>" }`. Do not set
   `robots`: the layout does.
3. Add one line to `V2_TWINS` in `lib/ui-v2.ts`:
   `"/services": { to: "/v2/services", ready: false }`.
   For a family of pages: `"/services/*": { to: "/v2/services/*", ready: false }`.
4. Link with real addresses (`/services`), never `/v2/...`. For the active
   menu item use `canonicalPath(usePathname())`.
5. Keep the page static: no `cookies()`, `headers()` or `searchParams` in a
   server component unless the old page was already dynamic.
6. When it is finished and checked, set `ready: true`. From then on the
   site-wide switch serves it (after the next deploy with `PVS_UI_V2=on`).

`tests/ui-v2.test.ts` fails if a listed twin has no page file.

Rules for page content: no invented prices, reviews or numbers (write
CONFIRM and list it), plain words, no long dashes, no blur or gradient text,
no card inside a card, 48 px touch targets.

Things that render outside the layout (dialogs, sheets, toasts in a portal)
must carry `data-ui="v2"` themselves. The kit's Sheet and HoldToDelete do.

## Tokens

CSS variables (global, `--pvs-` prefix), same names in the app:

- Colour: `--pvs-navy-950` ... `--pvs-navy-600`, `--pvs-sun`, `--pvs-sun-soft`,
  `--pvs-sky`, `--pvs-sky-deep`, `--pvs-grass`, `--pvs-danger`,
  `--pvs-danger-soft`, `--pvs-white`, `--pvs-text-strong`, `--pvs-text-body`,
  `--pvs-text-muted`, `--pvs-text-faint`. A `DEFAULT` key adds nothing to the
  name (`color.sun.DEFAULT` is `--pvs-sun`).
- Space: `--pvs-space-1` ... (4 px scale). Radius: `--pvs-radius-sm|md|lg`.
- Size: `--pvs-size-touch` (48 px), `--pvs-size-touch-glove`.
- Motion: `--pvs-dur-feedback`, `--pvs-dur-feedback-max`, `--pvs-dur-panel`,
  `--pvs-dur-panel-max`, `--pvs-dur-undo-window`, `--pvs-dur-hold-to-delete`,
  `--pvs-ease-out`, `--pvs-ease-in-out`.
- Type: `--pvs-type-family`, `--pvs-type-xs` ... `--pvs-type-2xl`.

Tailwind: `bg-pvs-navy-900`, `text-pvs-sun`, `text-pvs-text-muted`,
`border-pvs-navy-700`, `min-h-pvs-touch`, `rounded-pvs-md`,
`duration-pvs-feedback`, `duration-pvs-panel`, `ease-pvs-out`.

In script: `import { MS, EASE } from "@/components/ui2"` (milliseconds and
bezier numbers read from the same file).

## The kit: `import { ... } from "@/components/ui2"`

| Piece | Props | Notes |
| --- | --- | --- |
| `Button` | `variant?: "primary" \| "secondary" \| "ghost" \| "danger"`, `size?: "md" \| "lg"`, `block?`, `asChild?`, button props | 48 px (56 px `lg`). Press feedback. `asChild` to style a link. |
| `Tabs` | `items: {id, label, content}[]`, `label`, `value?`, `defaultValue?`, `onValueChange?` | Sliding marker. Arrow keys. |
| `ExpandCard` | `title`, `summary?`, `defaultOpen?`, `open?`, `onOpenChange?`, `children` | A card that opens. |
| `Spotlight` | div props | Light follows the mouse. Mouse only. Give it the child's corner radius. |
| `AnimatedList` | `items`, `getKey`, `renderItem`, `as?: "ul" \| "ol"`, `className?`, `itemClassName?` | Rows slide on reorder. |
| `useUndo` | `(options?: {windowMs?})` returns `{pending, error, run, undo, flush}` | `run({label, apply?, commit, revert})`. Commit after 6 s. |
| `UndoToast` | `undo`, `undoLabel?` | Place once. Countdown bar. |
| `Toggle` | `checked`, `onCheckedChange`, `label`, `hideLabel?`, `disabled?`, `id?` | `role="switch"`. |
| `HoldToDelete` | `onDelete`, `label?`, `confirmTitle?`, `confirmBody?`, `confirmLabel?`, `cancelLabel?`, `holdMs?`, `disabled?` | 900 ms hold. Keyboard gets a confirm dialog. |
| `ProgressBar` | `value`, `max?`, `label`, `valueText?` | Real values only. |
| `Sheet` | `open`, `onOpenChange`, `title`, `description?`, `closeLabel?`, `children` | Bottom sheet. Drag the handle to close. |
| `RouteLine` | `stops: {id, label, detail?}[]`, `current`, `label` | Stops on a line. |
| `TransitionLink` | `href`, anchor props | `next/link` inside a view transition. |
| `useTransitionRouter` | returns `(href) => void` | Same, from code. |
| `startViewTransition` | `(update) => Promise<void>` | Falls back to a plain update. Wrap React state in `flushSync`. |
| `Stack` | `gap?`, `align?`, `as?` | Column. |
| `Row` | `gap?`, `align?`, `justify?`, `wrap?`, `as?` | Row, wraps by default. |
| `Section` | `title?`, `intro?`, `narrow?`, `as?` | Page band, max 1200 px. |
| `Card` | `padding?: 0 \| 4 \| 5 \| 6`, `as?` | navy-900, 1 px navy-700 border. Never nested. |

`gap` is a step of the 4 px scale: `0 1 2 3 4 5 6 8 10 12 16`.

Motion: feedback 120 ms, panels 240 ms, undo window 6 s, hold 900 ms, all
from the tokens. Every moving piece checks `useReducedMotion()` or the
`prefers-reduced-motion` media query. The hold ring keeps its timing under
reduced motion on purpose: it is the only sign the hold is counting.

Pure logic with tests: `components/ui2/undo.ts`, `components/ui2/hold.ts`,
`components/ui2/motion.ts`.

See every piece: turn the preview on, then open `/v2/kit`.

## The preview

- On: sign in, open `/admin/site/preview`, press "Preview the new design on
  this device". Lasts 30 days on that browser.
- Off: the Exit button on the Preview badge, or "Back to the current design"
  on the same admin page.

## On for everyone

Set `PVS_UI_V2=on` in the hosting environment (Vercel, Production) and
redeploy. Only pages marked `ready: true` are served; today none are. To go
back, remove the variable and redeploy.

This needs `next.config.js` to call `v2SwitchRewrites()` (the lead's file):

```js
// ui_v2 "on for everyone": finished new pages at their real addresses.
// Empty unless PVS_UI_V2 is "on". The list is in lib/ui-v2.ts (ready twins).
function uiV2Rewrites() {
  if ((process.env.PVS_UI_V2 || "").trim().toLowerCase() !== "on") return [];
  try {
    return require("./lib/ui-v2.ts").v2SwitchRewrites(process.env.PVS_UI_V2);
  } catch (err) {
    console.warn("[ui_v2] PVS_UI_V2 is on but lib/ui-v2.ts could not be loaded. Serving the current design.", err);
    return [];
  }
}

// inside nextConfig:
async rewrites() {
  return { beforeFiles: uiV2Rewrites(), afterFiles: [], fallback: [] };
},
```

Loading the `.ts` file from `next.config.js` needs Node 22.18 or newer at
build time. On an older Node the catch runs and the current site is served.

## Checks

```
npm run typecheck
npm run lint
npm test
flock /home/user/.locks/heavy.lock npm run build
npx tsx --test tests/pvs-tokens.test.ts tests/ui-v2.test.ts tests/ui2-kit.test.ts
node scripts/check-overflow.mjs http://localhost:3301 / /quote /services
node scripts/check-overflow.mjs --preview-cookie "<token>" http://localhost:3301 / /quote /v2/kit
```

`check-overflow` loads each path at 320, 390, 430, 768 and 1280 px and fails
on sideways scroll or any console error, printing the widest element at
fault.

## Proof that ui_v2 off changes nothing

Measured on 2026-12-27: production builds of main (7b00248) and of this
branch with main merged in, both run with `next start`, same six addresses
fetched with no cookie.

| Address | Result |
| --- | --- |
| `/sitemap.xml` | Byte-identical (32,501 bytes). |
| `/robots.txt` | Byte-identical (170 bytes). |
| `/`, `/quote`, `/services`, `/winter-packages` | Same length to the byte. Same tags in the same order, same text, same metadata, same structured data, same number of stylesheets (2) and scripts. |

The only characters that differ in those four pages are build fingerprints:
the build id, the hashed file names of the stylesheet and of script chunks,
and the internal ids that go with them. They change on every build of any
branch. With those names masked, the markup and the server payload are equal.

Why the fingerprints moved: the stylesheet gained the token variables and
the utility classes the new components use (127 KB to 134 KB, no existing
rule changed), and `components/site-chrome.tsx` gained one check. The new
design's own rules are a separate 2 KB file that only new pages load.

Response headers are the same, including `Cache-Control` and the prerender
markers: `/services` is still served from the static cache.

Route table: every route that exists on main has the same static or dynamic
marker on the branch. Six routes are new: `/v2`, `/v2/quote`, `/v2/kit`
(static), `/admin/site/preview`, `/api/admin/ui-v2-preview`,
`/api/ui-v2/exit` (dynamic). Middleware is new (35 kB) and is not invoked
for these requests: see below.

`node scripts/check-overflow.mjs` gives the same report for `/`, `/quote`
and `/services` on main and on the branch (it finds sideways scroll on the
current site at 768 px, and on `/quote` at 320 px; not fixed here).

The middleware is not invoked for these requests. Its build manifest lists
two matchers, `/v2/:path*` and the public pages with
`has: cookie pvs_ui_v2`. Under `next start`:

| Request | Status | `x-pvs-ui-v2` | Served |
| --- | --- | --- | --- |
| `/`, `/quote`, `/services`, no cookie | 200 | absent | current page |
| same, with an unrelated cookie | 200 | absent | current page |
| `/v2`, `/v2/quote`, `/v2/kit`, no cookie | 404 | `not-found` | 404 page |
| `/`, `/quote`, forged cookie | 200 | `pass` | current page |
| `/`, `/quote`, valid cookie | 200 | `preview` | new page, `no-store` |
| `/services`, valid cookie | 200 | `pass` | current page (no twin) |

The routes manifest has the same (empty) rewrites as main, with and without
the `next.config.js` patch above, while `PVS_UI_V2` is unset.

The switch was exercised once with the patch applied, `PVS_UI_V2=on` and
`/` marked ready on a throwaway build: the manifest held exactly one rewrite
(`/` to `/v2`), a visitor with no cookie got the new home page at `/` with
no middleware header, `/quote` stayed the current page, `/v2` still answered
404, and the sitemap and robots files were byte-identical to main. With the
real list (no page ready) the switch changes nothing.

To repeat: build both, start both, `curl` each address from each, and
compare after masking `/_next/static/...` file names and the build id.
