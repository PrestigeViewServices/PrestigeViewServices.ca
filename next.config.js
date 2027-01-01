/**
 * Content-Security-Policy: every external host the site legitimately talks
 * to is listed explicitly — anything else is blocked by the browser. If you
 * add a new third-party script/embed, its host MUST be added here or it
 * silently won't load.
 *
 * Notes:
 * - 'unsafe-inline' in script-src is required by Next.js's runtime bootstrap
 *   and the GA/Meta inline snippets (no nonce plumbing yet). The main
 *   protection here is the strict external-host allowlist.
 * - frame-ancestors 'none' = nobody can iframe this site (clickjacking).
 *   One exception: the PVS Dispatch app may frame the /admin pages, so the
 *   owner can work in the dashboard from inside that app. Only that one
 *   address, only /admin (see lib/dispatch-embed.ts, which reads the same
 *   variable). Every other page still refuses all frames.
 */
const isDev = process.env.NODE_ENV !== "production";

const DISPATCH_APP_ORIGIN = (
  process.env.NEXT_PUBLIC_DISPATCH_APP_ORIGIN || "https://app.prestigeviewservices.ca"
).replace(/\/+$/, "");

const buildCsp = (frameAncestors) => [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline'",
    // Next.js dev builds wrap every module in eval() for HMR and source maps.
    // Without this, nothing hydrates on localhost and the whole site is
    // click-dead while developing. Never emitted in production builds.
    isDev ? "'unsafe-eval'" : null,
    "https://www.googletagmanager.com", // Google Analytics
    "https://connect.facebook.net", // Meta pixel
    "https://cdn.trustindex.io", // Google reviews widget
    "https://va.vercel-scripts.com", // @vercel/analytics
  ]
    .filter(Boolean)
    .join(" "),
  "style-src 'self' 'unsafe-inline' https://cdn.trustindex.io",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://cdn.trustindex.io",
  "media-src 'self' https://res.cloudinary.com",
  [
    "connect-src 'self'",
    "https://*.google-analytics.com https://*.analytics.google.com",
    "https://www.googletagmanager.com https://stats.g.doubleclick.net",
    "https://www.facebook.com",
    "https://*.trustindex.io",
    "https://va.vercel-scripts.com https://vitals.vercel-insights.com",
  ].join(" "),
  [
    "frame-src",
    "https://aurorasuite.ca", // quote/contact lead form iframe
    "https://docs.google.com", // careers application questionnaire (Google Forms)
    "https://www.facebook.com",
    "https://*.trustindex.io",
  ].join(" "),
  "worker-src 'self' blob:",
  `frame-ancestors ${frameAncestors}`,
  "object-src 'none'",
  "base-uri 'self'",
  // 'self' + the Meta pixel's form-based transport (facebook.com/tr) —
  // without it the pixel logs a CSP violation on every page view.
  "form-action 'self' https://www.facebook.com",
  "upgrade-insecure-requests",
].join("; ");

/** `framedBy` is null for "nobody", or the one address allowed to frame the page. */
const securityHeaders = (framedBy) => [
  { key: "Content-Security-Policy", value: buildCsp(framedBy || "'none'") },
  {
    // Browsers remember to ALWAYS use HTTPS for this domain (2 years).
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // X-Frame-Options cannot name one allowed address, so the pages the
  // Dispatch app may frame rely on frame-ancestors above and leave it out.
  ...(framedBy ? [] : [{ key: "X-Frame-Options", value: "DENY" }]),
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Rep canvassing map uses geolocation; nothing needs camera/mic/payment.
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

// ui_v2 site-wide switch. Returns no rewrites unless PVS_UI_V2=on, so the
// current site's routing is untouched until the owner turns it on. Only pages
// marked ready in lib/ui-v2.ts are rewritten to their new-design twins.
function uiV2Rewrites() {
  if ((process.env.PVS_UI_V2 || "").trim().toLowerCase() !== "on") return [];
  try {
    return require("./lib/ui-v2.ts").v2SwitchRewrites(process.env.PVS_UI_V2);
  } catch (err) {
    console.warn(
      "[ui_v2] PVS_UI_V2 is on but lib/ui-v2.ts could not be loaded. Serving the current design.",
      err,
    );
    return [];
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Don't advertise the framework in response headers.
  poweredByHeader: false,
  async rewrites() {
    return { beforeFiles: uiV2Rewrites(), afterFiles: [], fallback: [] };
  },
  // Care Plans was retired 2026-08-23 at the owner's request. Old inbound
  // links and any lingering search results land on the services hub instead
  // of a 404. Permanent so the ranking signal transfers.
  async redirects() {
    return [
      { source: "/care-plans", destination: "/services", permanent: true },
      // Commercial snow removal was discontinued. Old links and search
      // results land on the residential snow plans instead of a 404.
      { source: "/commercial-snow-removal", destination: "/winter-packages", permanent: true },
      // Towns PVS no longer serves (FORMER_TOWNS in lib/content/service-areas.ts).
      { source: "/service-areas/:town(renfrew|cobden|arnprior|eganville|laurentian-valley)", destination: "/service-areas", permanent: true },
      { source: "/services/:slug/:town(renfrew|cobden|arnprior|eganville|laurentian-valley)", destination: "/service-areas", permanent: true },
      // Lawn care is offered in Petawawa and Pembroke only.
      { source: "/services/:slug(lawn-mowing|aeration|dethatching|overseeding)/:town(deep-river|chalk-river)", destination: "/services/:slug", permanent: true },
    ];
  },
  async headers() {
    const framed = securityHeaders(DISPATCH_APP_ORIGIN);
    return [
      // Everything except the dashboard and the Dispatch hand-over.
      { source: "/((?!admin$|admin/|api/admin/sso$).*)", headers: securityHeaders(null) },
      { source: "/admin/:path*", headers: framed },
      { source: "/api/admin/sso", headers: framed },
    ];
  },
  images: {
    // === Remote hosts (none today) ===
    // Add an entry here before referencing an image hosted off our own domain
    // via next/image. We do NOT use any remote image hosts at the moment —
    // every image on the site lives under /public/images/.
    //
    // Example (uncomment + adapt when needed):
    // remotePatterns: [
    //   { protocol: "https", hostname: "images.unsplash.com" }, // hero photos
    //   { protocol: "https", hostname: "cdn.shopify.com" },     // product shots
    // ],
    remotePatterns: [],

    // === Local SVGs ===
    // /public/images/gallery/sample.svg ships as a placeholder. Next/Image
    // refuses to serve SVGs by default because malicious SVGs can embed
    // scripts. We allow them but lock them down with a CSP that disables
    // scripts and sandboxes the image. Safe for self-hosted assets.
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
};

module.exports = nextConfig;
