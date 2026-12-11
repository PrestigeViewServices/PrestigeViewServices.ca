import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";
import { services } from "@/lib/content/services";
import { serviceAreas, serviceOfferedInArea } from "@/lib/content/service-areas";
import { workCategories } from "@/lib/content/work-categories";
import { activeRoles } from "@/lib/content/careers";
import { guides } from "@/lib/content/guides";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteConfig.url.replace(/\/$/, "");
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/quote`, lastModified: now, changeFrequency: "weekly", priority: 0.95 },
    { url: `${base}/request-service`, lastModified: now, changeFrequency: "weekly", priority: 0.95 },
    { url: `${base}/refer`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/services`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/service-areas`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/our-work`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/reviews`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/insurance`, lastModified: now, changeFrequency: "yearly", priority: 0.6 },
    { url: `${base}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/support`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/careers`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/winter-packages`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/winter-work`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/fall-winter`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/live-map`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${base}/customer-portal`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/meet-sam`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/seasonal-planner`, lastModified: now, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/faq`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];

  const serviceRoutes: MetadataRoute.Sitemap = services.map((s) => ({
    url: `${base}/services/${s.slug}`,
    lastModified: now,
    changeFrequency: "monthly",
    priority: 0.85,
  }));

  const areaRoutes: MetadataRoute.Sitemap = serviceAreas.map((a) => ({
    url: `${base}/service-areas/${a.slug}`,
    lastModified: now,
    changeFrequency: "monthly",
    priority: 0.85,
  }));

  // Service + Area combination pages, captures "<service> + <city>"
  // search intent. Snow combos only exist where snow coverage does
  // (Petawawa active, Pembroke expanding).
  const comboRoutes: MetadataRoute.Sitemap = [];
  for (const s of services) {
    for (const a of serviceAreas) {
      if (!serviceOfferedInArea(s.slug, a)) continue;
      comboRoutes.push({
        url: `${base}/services/${s.slug}/${a.slug}`,
        lastModified: now,
        changeFrequency: "monthly",
        priority: 0.8,
      });
    }
  }

  const workRoutes: MetadataRoute.Sitemap = workCategories.map((c) => ({
    url: `${base}/our-work/${c.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  const guideRoutes: MetadataRoute.Sitemap = guides.map((g) => ({
    url: `${base}/guides/${g.slug}`,
    lastModified: new Date(g.dateModified),
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  const roleRoutes: MetadataRoute.Sitemap = activeRoles().map((r) => ({
    url: `${base}/careers/${r.slug}`,
    lastModified: new Date(r.datePosted),
    changeFrequency: "weekly",
    priority: 0.75,
  }));

  return [
    ...staticRoutes,
    ...serviceRoutes,
    ...areaRoutes,
    ...comboRoutes,
    ...workRoutes,
    ...guideRoutes,
    ...roleRoutes,
  ];
}
