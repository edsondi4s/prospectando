import {
  applyCatalogItems,
  composeCatalogItemPage,
  defaultIdFactory,
  findCatalogItem,
  nodeTreeSchema,
  themeSchema,
  type ComposeContext,
  type SiteNode,
} from "@leadstudio/site-schema"
import type { Metadata } from "next"
import { cache } from "react"
import { z } from "zod"
import { CheckoutBar } from "@/components/billing/checkout-bar"
import { SitePreview } from "@/components/prototypes/site-preview"
import { parseCatalog } from "@/lib/public-site"
import { createAdminClient } from "@/lib/supabase/admin"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"

/**
 * Protótipo compartilhado com o cliente: público, somente leitura, sem login.
 * O token só vale para este protótipo e pode ser revogado ou expirar. A página
 * nunca é indexada e não envia o token como Referer para links externos.
 */
export const dynamic = "force-dynamic"

const TOKEN = /^[0-9a-f]{64}$/

const sharedSchema = z.object({
  name: z.string(),
  theme: z.unknown(),
  /** Ajustes de velocidade do editor (sem eles, padrão). */
  performance: z.object({ reduceMotion: z.boolean().optional(), disableHeroVideo: z.boolean().optional() }).partial().catch({}).optional(),
  globals: z.object({ header: z.unknown(), footer: z.unknown() }).partial(),
  catalog: z.unknown().optional(),
  pages: z.array(
    z.object({
      path: z.string(),
      title: z.string(),
      seo: z.object({ title: z.string(), description: z.string() }).partial().nullable(),
      content: z.unknown(),
    }),
  ),
})

type Shared = z.infer<typeof sharedSchema>

function tree(value: unknown, root: SiteNode["type"]): SiteNode | null {
  const parsed = nodeTreeSchema(root).safeParse(value)
  return parsed.success ? parsed.data : null
}

/** Uma leitura por requisição (metadados e página compartilham o resultado e a contagem). */
const load = cache(async (token: string): Promise<Shared | null | "rate_limited"> => {
  if (!TOKEN.test(token)) return null
  if (!(await checkRateLimit("shareView"))) return "rate_limited"
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("get_shared_prototype", { p_token: token })
  if (error) {
    logger.error({ err: error }, "falha ao abrir protótipo compartilhado")
    return null
  }
  const parsed = sharedSchema.safeParse(data)
  return parsed.success ? parsed.data : null
})

const offerSchema = z.object({
  live: z.boolean(),
  plan: z.object({ name: z.string(), amountCents: z.number(), setupFeeCents: z.number(), interval: z.enum(["month", "year"]), trialDays: z.number().default(0) }),
})

/** Plano oferecido no link (só com Stripe conectado e plano escolhido); null = sem botão. */
async function loadOffer(token: string): Promise<z.infer<typeof offerSchema> | null> {
  const admin = createAdminClient()
  if (!admin) return null
  const { data, error } = await admin.rpc("billing_checkout_target", { p_token: token })
  if (error) {
    logger.warn({ err: error }, "prévia: falha ao ler a oferta")
    return null
  }
  const parsed = offerSchema.safeParse(data)
  return parsed.success ? parsed.data : null
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  const shared = await load(token)
  const base: Metadata = { robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" }
  if (!shared || shared === "rate_limited") return { ...base, title: { absolute: "Protótipo indisponível" } }
  const home = shared.pages[0]
  return {
    ...base,
    title: { absolute: home?.seo?.title || shared.name },
    ...(home?.seo?.description ? { description: home.seo.description } : {}),
  }
}

type Theme = z.infer<typeof themeSchema>

/** Contexto para montar o catálogo na prévia (o telefone vem do rodapé, que só tem dados reais do negócio). */
function previewContext(shared: Shared, theme: Theme, paths: string[]): ComposeContext {
  const footer = tree(shared.globals.footer, "footer")
  const tel = footer?.type === "footer" ? footer.props.contact.find((c) => c.href?.startsWith("tel:"))?.href : undefined
  return {
    business: { name: shared.name, ...(tel ? { phone: tel.slice(4) } : {}) },
    paths: new Set(paths),
    newId: defaultIdFactory("c"),
    layout: theme.layout,
    spacing: theme.spacing,
    shadows: theme.shadows,
  }
}

/** Páginas válidas com os itens do catálogo cadastrados. */
function sharedPages(shared: Shared, theme: Theme): { path: string; root: SiteNode }[] {
  const pages = shared.pages.flatMap((p) => {
    const root = tree(p.content, "page")
    return root ? [{ path: p.path, root }] : []
  })
  return applyCatalogItems(pages, parseCatalog(shared.catalog), previewContext(shared, theme, pages.map((p) => p.path)))
}

/** Página de item do catálogo na prévia. */
function catalogPreview(shared: Shared, pages: { path: string; root: SiteNode }[], theme: Theme, path: string): SiteNode | null {
  const match = findCatalogItem(pages, path)
  return match ? composeCatalogItemPage(previewContext(shared, theme, pages.map((p) => p.path)), match) : null
}

function Unavailable({ title, text }: { title: string; text: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-center">
      <div className="grid max-w-sm gap-2">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </main>
  )
}

export default async function SharedPrototypePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ page?: string; assinatura?: string }>
}) {
  const { token } = await params
  const { page: pagePath, assinatura } = await searchParams
  const shared = await load(token)
  if (shared === "rate_limited") {
    return <Unavailable title="Muitos acessos em pouco tempo" text="Aguarde um minuto e recarregue a página." />
  }
  if (!shared) {
    return <Unavailable title="Protótipo indisponível" text="Este link expirou, foi desativado ou não existe. Peça um novo link a quem enviou." />
  }

  const theme = themeSchema.safeParse(shared.theme)
  const pages = theme.success ? sharedPages(shared, theme.data) : []
  const current = pages.find((p) => p.path === pagePath) ?? (pagePath?.startsWith("/catalogo/") ? undefined : pages[0])
  const root = current ? current.root : theme.success ? catalogPreview(shared, pages, theme.data, pagePath ?? "") : null
  if (!theme.success || !root) {
    return <Unavailable title="Não foi possível exibir este protótipo" text="O conteúdo está em um formato inesperado. Avise quem enviou o link." />
  }

  const base = `/p/${token}`
  const offer = await loadOffer(token)
  return (
    <>
      <SitePreview
        theme={theme.data}
        header={tree(shared.globals.header, "header")}
        footer={tree(shared.globals.footer, "footer")}
        root={root}
        mode={{
          interactive: true,
          pageHref: (path) => (path === "/" ? base : `${base}?page=${encodeURIComponent(path)}`),
          ...(current ? {} : { anchorPage: "/" }),
          reduceMotion: shared.performance?.reduceMotion === true,
          disableHeroVideo: shared.performance?.disableHeroVideo === true,
        }}
      />
      {offer || assinatura ? (
        <CheckoutBar token={token} plan={offer && !offer.live ? offer.plan : null} status={offer?.live ? "ativa" : assinatura} />
      ) : (
        <p className="pointer-events-none fixed right-3 bottom-3 rounded-full border border-black/10 bg-white/90 px-3 py-1 text-xs text-neutral-700 shadow-sm backdrop-blur">
          Prévia do protótipo, ainda não publicada
        </p>
      )}
    </>
  )
}
