/** Classificação de rotas usada pelo proxy (autenticação e indexação). */
export const AUTH_PAGES = ["/login", "/signup", "/forgot-password"] as const
const PROTECTED_PREFIXES = ["/o", "/account", "/onboarding", "/invite", "/cliente", "/mfa", "/reset-password"] as const
/** Únicas rotas indexáveis; todo o restante recebe X-Robots-Tag: noindex. */
const INDEXABLE = new Set(["/", "/robots.txt", "/sitemap.xml"])

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => matches(pathname, p))
}

export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some((p) => matches(pathname, p))
}

export function isIndexable(pathname: string): boolean {
  return INDEXABLE.has(pathname)
}

/** Rotas protegidas acessíveis com AAL1 mesmo quando há fator MFA pendente. */
export function allowsPendingMfa(pathname: string): boolean {
  return matches(pathname, "/mfa")
}

/** Rotas que renderizam os sites publicados: só pelos domínios dos sites. */
export function isSiteInternalPath(pathname: string): boolean {
  return matches(pathname, "/sites")
}
