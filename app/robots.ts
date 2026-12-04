import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const base = siteConfig.url.replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api/", "/q/", "/v/", "/pay/", "/hub/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
