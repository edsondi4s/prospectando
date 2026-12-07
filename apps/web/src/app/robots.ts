import { resolveAppUrl } from "@/lib/app-url"
import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  const base = resolveAppUrl() ?? "http://localhost:3000"
  return {
    rules: [{ userAgent: "*", allow: "/$", disallow: "/" }],
    sitemap: `${base}/sitemap.xml`,
  }
}
