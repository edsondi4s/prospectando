import { resolveAppUrl } from "./app-url"

/**
 * Sites publicados são servidos por este mesmo app, mas em outro domínio:
 * - o host do painel (NEXT_PUBLIC_APP_URL) continua sendo o painel;
 * - `<endereço>.<SITES_ROOT_DOMAIN>` abre o site pelo subdomínio;
 * - qualquer outro host é um domínio personalizado (procurado no banco).
 * Domínio diferente do painel = origem diferente: os scripts dos clientes
 * (pixels, scripts aprovados) nunca rodam junto da sessão do painel.
 */

export type SiteHost =
  | { kind: "app" }
  | { kind: "slug"; slug: string }
  | { kind: "domain"; host: string }
  /** Subdomínio do domínio dos sites que não é um endereço válido. */
  | { kind: "unknown" }

export interface HostConfig {
  /** Hostname do painel (sem porta). */
  appHost: string | null
  /** Domínio raiz dos subdomínios dos sites (ex.: meusites.com.br). */
  sitesRoot: string | null
}

/** Endpoint de coleta das métricas no domínio do site (mesma origem, sem CORS). */
export const SITE_COLLECT_PATH = "/ls-collect"

export const SITE_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

/** Hostname em minúsculas, sem porta e sem o ponto final. */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null
  let host = raw.trim().toLowerCase()
  if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1) || null // IPv6
  host = host.replace(/:\d+$/, "").replace(/\.$/, "")
  return /^[a-z0-9.-]{1,253}$/.test(host) ? host : null
}

export function readHostConfig(env: Record<string, string | undefined> = process.env): HostConfig {
  let appHost: string | null = null
  try {
    const appUrl = resolveAppUrl(env)
    appHost = appUrl ? new URL(appUrl).hostname.toLowerCase() : null
  } catch {
    appHost = null
  }
  const configured = normalizeHost(env.SITES_ROOT_DOMAIN)
  // Em desenvolvimento, `endereco.localhost:3000` funciona sem configurar DNS.
  const sitesRoot = configured ?? (env.NODE_ENV === "production" ? null : "localhost")
  return { appHost, sitesRoot }
}

export function classifyHost(rawHost: string | null | undefined, config: HostConfig): SiteHost {
  const host = normalizeHost(rawHost)
  // Sem host, IP ou o próprio painel: painel (health checks e acesso interno incluídos).
  if (!host || host === config.appHost || host === "localhost" || IPV4.test(host) || host.startsWith("[")) return { kind: "app" }
  // Endereços da própria Vercel (produção e previews de cada deploy) são sempre o painel.
  if (host.endsWith(".vercel.app")) return { kind: "app" }
  const root = config.sitesRoot
  if (root && host.endsWith(`.${root}`)) {
    const sub = host.slice(0, -(root.length + 1))
    return SITE_SLUG.test(sub) ? { kind: "slug", slug: sub } : { kind: "unknown" }
  }
  if (root && host === root) return { kind: "unknown" }
  // Qualquer outro host é um domínio personalizado (só abre se estiver verificado no banco).
  // Sem host do painel conhecido, não há como separar: fica o painel.
  return root || config.appHost ? { kind: "domain", host } : { kind: "app" }
}

/** Segmento interno da rota do site (`/sites/<chave>/...`). */
export function siteKey(site: { kind: "slug"; slug: string } | { kind: "domain"; host: string }): string {
  return site.kind === "slug" ? `s~${site.slug}` : `d~${site.host}`
}

export function parseSiteKey(key: string): { slug: string; host?: undefined } | { host: string; slug?: undefined } | null {
  const decoded = decodeURIComponent(key)
  if (decoded.startsWith("s~")) {
    const slug = decoded.slice(2)
    return SITE_SLUG.test(slug) ? { slug } : null
  }
  if (decoded.startsWith("d~")) {
    const host = normalizeHost(decoded.slice(2))
    return host && host.includes(".") ? { host } : null
  }
  return null
}

/**
 * Endereço público de um site: o domínio personalizado ativo, se houver;
 * senão o subdomínio (com o protocolo e a porta do painel em desenvolvimento).
 */
export function publicSiteUrl(
  site: { slug: string | null; primaryHost?: string | null },
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (site.primaryHost) return `https://${site.primaryHost}`
  const { sitesRoot } = readHostConfig(env)
  if (!site.slug || !sitesRoot) return null
  let protocol = "https:"
  let port = ""
  try {
    const app = new URL(resolveAppUrl(env) ?? "")
    if (sitesRoot === "localhost" || app.hostname === "localhost") {
      protocol = app.protocol
      port = app.port ? `:${app.port}` : ""
    }
  } catch {
    // Sem URL do painel: https padrão.
  }
  return `${protocol}//${site.slug}.${sitesRoot}${port}`
}
