import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { ArrowRight, Layers, MapPin, ShieldCheck, Sparkles, Wand2, Globe } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Logo } from "@/components/logo"
import { AdminRoot } from "@/components/admin-root"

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

const features = [
  {
    icon: MapPin,
    title: "Prospecção por região e nicho",
    body: "Busca de empresas com dados abertos do OpenStreetMap, filtros de website e contato, deduplicação e score de oportunidade.",
  },
  {
    icon: Sparkles,
    title: "Websites gerados com IA",
    body: "Análise do negócio, posicionamento, estrutura de páginas, copywriting e identidade visual em um fluxo assíncrono e auditável.",
  },
  {
    icon: Wand2,
    title: "Editor visual profissional",
    body: "Componentes, camadas, responsividade, histórico de versões e salvamento automático com controle de concorrência.",
  },
  {
    icon: Globe,
    title: "Publicação com domínio próprio",
    body: "Subdomínios automáticos, domínios personalizados com SSL, SEO técnico e controle de indexação por site.",
  },
  {
    icon: Layers,
    title: "Pipeline comercial",
    body: "Kanban com histórico, responsáveis, tags e lembretes — do primeiro contato à conversão.",
  },
  {
    icon: ShieldCheck,
    title: "Segurança desde a base",
    body: "Isolamento multi-tenant com RLS, RBAC por papel, MFA, auditoria e políticas de conteúdo estritas.",
  },
]

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "LeadStudio AI",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description,
}

function Landing() {
  return (
    <div className="relative isolate min-h-dvh overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 h-[38rem] bg-[radial-gradient(60%_50%_at_50%_0%,color-mix(in_oklab,var(--primary)_28%,transparent),transparent_70%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_65%)] bg-[size:64px_64px] opacity-40"
      />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <nav aria-label="Principal" className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Entrar</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">Criar conta</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto flex max-w-4xl flex-col items-center px-4 pt-16 pb-20 text-center sm:px-6 sm:pt-24">
          <Badge tone="primary" className="mb-6">
            <Sparkles aria-hidden /> Acesso antecipado
          </Badge>
          <h1 className="font-display text-[40px] leading-[1.08] font-medium tracking-[-0.025em] text-balance sm:text-[60px]">
            Encontre clientes.
            <br />
            <span className="text-primary-text">
              Entregue o site antes da reunião.
            </span>
          </h1>
          <p className="mt-6 max-w-2xl text-base text-muted-foreground text-pretty sm:text-lg">{description}</p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">
                Começar agora <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/login">Já tenho conta</Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="recursos" className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <h2 id="recursos" className="sr-only">
            Recursos
          </h2>
          <ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title: featureTitle, body }) => (
              <li key={featureTitle} className="bg-surface p-6 transition-colors hover:bg-surface-2/60">
                <div className="mb-4 flex size-9 items-center justify-center rounded-lg border border-border bg-surface-2 text-primary-text">
                  <Icon aria-hidden className="size-4" />
                </div>
                <h3 className="text-[15px] font-semibold tracking-tight">{featureTitle}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>© {new Date().getFullYear()} LeadStudio AI</span>
          <span>Dados tratados conforme a LGPD.</span>
        </div>
      </footer>

      <script
        type="application/ld+json"
        // JSON-LD estático, serializado com escape de "<".
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </div>
  )
}

/** Landing: fontes e tema do painel (fora do layout raiz; ver AdminRoot). */
export default function LandingPage() {
  return (
    <AdminRoot>
      <Landing />
    </AdminRoot>
  )
}
