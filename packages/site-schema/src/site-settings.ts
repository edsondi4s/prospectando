import { z } from "zod"
import { ASSET_PATH } from "./media"

/**
 * Configurações do site guardadas fora do documento (`prototypes.settings`):
 * SEO global (nome do site, imagem de compartilhamento, verificação do Google,
 * dados estruturados) e ajustes de velocidade. Pixels e scripts ficam em
 * tabelas próprias (com RBAC e auditoria) — ver catálogo abaixo.
 */

/** Imagem enviada usada nas configurações (mesmo caminho validado das fotos do site). */
const siteImageSchema = z
  .object({ path: z.string().regex(ASSET_PATH, "Caminho de imagem inválido."), width: z.number().int().min(1).max(10_000), height: z.number().int().min(1).max(10_000) })
  .strict()
export type SiteImage = z.infer<typeof siteImageSchema>

const plain = (max: number) => z.string().max(max).transform((v) => v.trim())

export const siteSettingsSchema = z
  .object({
    seo: z
      .object({
        siteName: plain(120).optional(),
        /** Descrição padrão (páginas sem descrição própria e compartilhamento). */
        description: plain(200).optional(),
        /** Favicon e ícone de atalho do celular: imagem enviada (quadrada, ≥ 192 px de preferência). */
        favicon: siteImageSchema.optional(),
        /** Imagem de compartilhamento enviada (1200×630 ideal). Tem prioridade sobre `ogImage`. */
        ogImageAsset: siteImageSchema.optional(),
        /** Imagem de compartilhamento (Open Graph) por link https. */
        ogImage: z.url({ protocol: /^https$/ }).max(2000).optional(),
        /** Token da meta tag google-site-verification. */
        googleVerification: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/).optional(),
        /** Publica JSON-LD LocalBusiness com os dados do negócio. */
        structuredData: z.boolean().optional(),
        /** Bloqueia a indexação do site inteiro. */
        noindex: z.boolean().optional(),
      })
      .strict()
      .optional(),
    performance: z
      .object({
        /** Desativa animações de entrada (melhora INP/CLS em aparelhos lentos). */
        reduceMotion: z.boolean().optional(),
        /** Troca o vídeo da abertura pela foto (economiza dados no celular). */
        disableHeroVideo: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
export type SiteSettings = z.infer<typeof siteSettingsSchema>

export function parseSiteSettings(input: unknown): SiteSettings {
  const parsed = siteSettingsSchema.safeParse(input ?? {})
  return parsed.success ? parsed.data : {}
}

// ---------------------------------------------------------------------------
// Integrações tipadas: o usuário informa só o ID; o snippet é gerado aqui.
// As regras de ID espelham app.integration_id_ok (banco).
// ---------------------------------------------------------------------------

export const INTEGRATION_PROVIDERS = ["ga4", "gtm", "google_ads", "meta_pixel", "tiktok_pixel", "clarity", "hotjar"] as const
export type IntegrationProviderId = (typeof INTEGRATION_PROVIDERS)[number]

export interface IntegrationInfo {
  label: string
  description: string
  idLabel: string
  example: string
  pattern: RegExp
  /** Origens que o site publicado precisa liberar na CSP para o snippet funcionar. */
  origins: string[]
}

export const INTEGRATION_CATALOG: Record<IntegrationProviderId, IntegrationInfo> = {
  ga4: {
    label: "Google Analytics 4",
    description: "Visitas, origem do tráfego e conversões.",
    idLabel: "ID de métricas",
    example: "G-XXXXXXXXXX",
    pattern: /^G-[A-Z0-9]{4,15}$/,
    origins: ["https://www.googletagmanager.com", "https://www.google-analytics.com", "https://region1.google-analytics.com"],
  },
  gtm: {
    label: "Google Tag Manager",
    description: "Contêiner para gerenciar outras tags.",
    idLabel: "ID do contêiner",
    example: "GTM-XXXXXXX",
    pattern: /^GTM-[A-Z0-9]{4,12}$/,
    origins: ["https://www.googletagmanager.com"],
  },
  google_ads: {
    label: "Google Ads",
    description: "Conversões e remarketing do Google Ads.",
    idLabel: "ID de conversão",
    example: "AW-123456789",
    pattern: /^AW-[0-9]{6,15}$/,
    origins: ["https://www.googletagmanager.com", "https://googleads.g.doubleclick.net", "https://www.googleadservices.com"],
  },
  meta_pixel: {
    label: "Meta Pixel (Facebook/Instagram)",
    description: "Conversões e públicos para anúncios da Meta.",
    idLabel: "ID do pixel",
    example: "123456789012345",
    pattern: /^[0-9]{8,20}$/,
    origins: ["https://connect.facebook.net", "https://www.facebook.com"],
  },
  tiktok_pixel: {
    label: "TikTok Pixel",
    description: "Conversões para anúncios do TikTok.",
    idLabel: "ID do pixel",
    example: "C1A2B3C4D5E6F7G8H9I0",
    pattern: /^[A-Z0-9]{10,30}$/,
    origins: ["https://analytics.tiktok.com"],
  },
  clarity: {
    label: "Microsoft Clarity",
    description: "Mapas de calor e gravações de sessão.",
    idLabel: "ID do projeto",
    example: "abcd1234ef",
    pattern: /^[a-z0-9]{6,20}$/,
    origins: ["https://www.clarity.ms"],
  },
  hotjar: {
    label: "Hotjar",
    description: "Mapas de calor e pesquisas.",
    idLabel: "ID do site",
    example: "1234567",
    pattern: /^[0-9]{5,12}$/,
    origins: ["https://static.hotjar.com", "https://script.hotjar.com"],
  },
}

export function isIntegrationProvider(value: string): value is IntegrationProviderId {
  return (INTEGRATION_PROVIDERS as readonly string[]).includes(value)
}

export function validIntegrationId(provider: IntegrationProviderId, id: string): boolean {
  return INTEGRATION_CATALOG[provider].pattern.test(id.trim())
}

/**
 * Snippet oficial de cada provedor, montado a partir do ID validado. Usado
 * SOMENTE na publicação (domínio isolado do site); nunca no painel/editor.
 */
export function trackingSnippet(provider: IntegrationProviderId, rawId: string): { head: string; bodyStart?: string } {
  const id = rawId.trim()
  if (!validIntegrationId(provider, id)) throw new Error(`ID inválido para ${provider}.`)
  switch (provider) {
    case "ga4":
    case "google_ads":
      return {
        head:
          `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>` +
          `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');</script>`,
      }
    case "gtm":
      return {
        head:
          `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');</script>`,
        bodyStart: `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${id}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`,
      }
    case "meta_pixel":
      return {
        head:
          `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');</script>`,
        bodyStart: `<noscript><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"/></noscript>`,
      }
    case "tiktok_pixel":
      return {
        head:
          `<script>!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=i;ttq._t=ttq._t||{};ttq._t[e]=+new Date;var o=d.createElement("script");o.type="text/javascript";o.async=!0;o.src=i+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${id}');ttq.page();}(window,document,'ttq');</script>`,
      }
    case "clarity":
      return {
        head: `<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${id}");</script>`,
      }
    case "hotjar":
      return {
        head: `<script>(function(h,o,t,j,a,r){h.hj=h.hj||function(){(h.hj.q=h.hj.q||[]).push(arguments)};h._hjSettings={hjid:${id},hjsv:6};a=o.getElementsByTagName('head')[0];r=o.createElement('script');r.async=1;r.src=t+h._hjSettings.hjid+j+h._hjSettings.hjsv;a.appendChild(r);})(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');</script>`,
      }
  }
}

// ---------------------------------------------------------------------------
// Scripts personalizados (Admin/Dev; ativação só por Admin). Regras = banco.
// ---------------------------------------------------------------------------

export const SCRIPT_PLACEMENTS = ["head", "body_end"] as const
export type ScriptPlacement = (typeof SCRIPT_PLACEMENTS)[number]
export const SCRIPT_MAX_BYTES = 20_000
export const SCRIPT_MAX_ORIGINS = 10
const ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/

export const customScriptInputSchema = z
  .object({
    name: z.string().trim().min(1, "Informe um nome.").max(80),
    placement: z.enum(SCRIPT_PLACEMENTS),
    content: z.string().min(1, "O script está vazio.").max(SCRIPT_MAX_BYTES, "Script maior que 20 mil caracteres."),
    allowedOrigins: z
      .array(z.string().trim().toLowerCase().regex(ORIGIN, "Origem deve ser https://dominio (sem caminho)."))
      .max(SCRIPT_MAX_ORIGINS, "No máximo 10 origens."),
  })
  .strict()
export type CustomScriptInput = z.infer<typeof customScriptInputSchema>

/** Origens externas referenciadas no script (src/fetch) que não foram declaradas. */
export function undeclaredOrigins(content: string, declared: readonly string[]): string[] {
  const found = new Set<string>()
  for (const m of content.matchAll(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}/gi)) found.add(m[0].toLowerCase())
  const ok = new Set(declared.map((o) => o.toLowerCase()))
  return [...found].filter((o) => !ok.has(o)).sort()
}
