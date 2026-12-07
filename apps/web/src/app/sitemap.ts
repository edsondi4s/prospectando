import { resolveAppUrl } from "@/lib/app-url"
import type { MetadataRoute } from "next"

export default function sitemap(): MetadataRoute.Sitemap {
  const base = resolveAppUrl() ?? "http://localhost:3000"
  return [{ url: `${base}/`, changeFrequency: "weekly", priority: 1 }]
}
