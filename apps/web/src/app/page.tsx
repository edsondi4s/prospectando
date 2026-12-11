import type { Metadata } from "next"
import { headers } from "next/headers"
import { AdminRoot } from "@/components/admin-root"
import { LandingContent } from "@/components/landing/landing-content"
import { SiteIntegrations } from "@/components/sites/site-integrations"
import { SiteTracker } from "@/components/sites/site-tracker"
import { loadLandingPlans, loadLandingSettings } from "@/lib/landing"

const title = "LeadStudio AI — Prospecção inteligente e websites com IA"
const description =
  "Encontre empresas sem presença digital, gere websites premium personalizados com IA e publique protótipos com domínio próprio."

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
  openGraph: { type: "website", title, description, locale: "pt_BR", siteName: "LeadStudio AI" },
  twitter: { card: "summary_large_image", title, description },
}

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "LeadStudio AI",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description,
}

/** Landing: fontes e tema do painel (fora do layout raiz; ver AdminRoot). */
export default async function LandingPage() {
  const [settings, plans, h] = await Promise.all([loadLandingSettings(), loadLandingPlans(), headers()])
  const nonce = h.get("x-nonce") ?? undefined
  const scripts = settings.scripts.filter((s) => s.enabled)
  return (
    <AdminRoot>
      <SiteIntegrations nonce={nonce} integrations={settings.integrations} scripts={scripts} placement="head" />
      <div className="min-h-dvh">
        <LandingContent description={description} plans={plans} />
      </div>
      <script
        type="application/ld+json"
        nonce={nonce}
        // JSON-LD estático, serializado com escape de "<".
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      {settings.analytics ? <SiteTracker siteId="landing" endpoint="/api/landing/collect" /> : null}
      <SiteIntegrations nonce={nonce} integrations={[]} scripts={scripts} placement="body_end" />
    </AdminRoot>
  )
}
