import { type Database } from "@leadstudio/db"
import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { buildAdminCsp, buildSiteCsp, generateNonce } from "./lib/csp"
import { readPublicEnv } from "./lib/env"
import { allowsPendingMfa, isAuthPage, isIndexable, isProtectedPath, isSiteInternalPath } from "./lib/routes"
import { classifyHost, readHostConfig, SITE_COLLECT_PATH, siteKey, type SiteHost } from "./lib/site-host"

/**
 * Requisição de um site publicado (subdomínio ou domínio personalizado):
 * reescreve para a rota interna /sites/<chave>/..., sem sessão do painel
 * (nenhum cookie é lido ou gravado) e com a CSP própria dos sites.
 */
function siteResponse(request: NextRequest, site: Exclude<SiteHost, { kind: "app" }>, nonce: string, requestId: string, dev: boolean) {
  const { pathname, search } = request.nextUrl
  const csp = buildSiteCsp({ nonce, dev })
  const finalize = (response: NextResponse) => {
    response.headers.set("content-security-policy", csp)
    response.headers.set("x-request-id", requestId)
    return response
  }
  if (site.kind === "unknown") {
    const response = new NextResponse("Site não encontrado.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } })
    response.headers.set("x-robots-tag", "noindex, nofollow")
    return finalize(response)
  }
  const headers = new Headers(request.headers)
  headers.set("x-nonce", nonce)
  headers.set("x-request-id", requestId)
  headers.set("content-security-policy", csp)
  // Cookies do navegador nunca chegam às rotas do site.
  headers.delete("cookie")
  const key = siteKey(site)
  let target: string
  if (pathname === SITE_COLLECT_PATH) target = "/sites/collect"
  else if (pathname === "/robots.txt" || pathname === "/sitemap.xml") target = `/sites/${key}${pathname}`
  else target = `/sites/${key}${pathname === "/" ? "" : pathname}`
  const url = request.nextUrl.clone()
  url.pathname = target
  url.search = search
  const response = NextResponse.rewrite(url, { request: { headers } })
  // HTML público e sem cookies: sempre revalidado (nonce novo a cada visita),
  // mas sem "no-store", que tiraria o site do cache de voltar/avançar (bfcache).
  if (target !== "/sites/collect") response.headers.set("cache-control", "private, no-cache")
  return finalize(response)
}

/**
 * Proxy (antigo middleware): renova a sessão Supabase, protege rotas,
 * aplica MFA pendente, CSP com nonce e política de indexação.
 * A autorização definitiva ocorre no servidor (requireOrg) e no banco (RLS).
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const dev = process.env.NODE_ENV !== "production"
  const nonce = generateNonce()
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID()
  const site = classifyHost(request.headers.get("host"), readHostConfig())
  if (site.kind !== "app") return siteResponse(request, site, nonce, requestId, dev)

  const envStatus = readPublicEnv()
  const csp = buildAdminCsp({
    nonce,
    supabaseUrl: envStatus.ok ? envStatus.env.NEXT_PUBLIC_SUPABASE_URL : undefined,
    dev,
    landing: pathname === "/",
  })

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-nonce", nonce)
  requestHeaders.set("x-request-id", requestId)
  requestHeaders.set("content-security-policy", csp)

  const finalize = (response: NextResponse) => {
    response.headers.set("content-security-policy", csp)
    response.headers.set("x-request-id", requestId)
    if (!isIndexable(pathname)) response.headers.set("x-robots-tag", "noindex, nofollow")
    return response
  }

  // Rotas internas dos sites só existem nos domínios dos sites.
  if (isSiteInternalPath(pathname)) {
    return finalize(new NextResponse("Página não encontrada.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }))
  }

  // Painel: /favicon.ico (pedido automático dos navegadores) aponta para o ícone, sem consultar a sessão.
  if (pathname === "/favicon.ico") return finalize(NextResponse.redirect(new URL("/leadstudio-icon.svg", request.url), 308))

  // Sem configuração do Supabase: exibe a página de configuração necessária.
  if (!envStatus.ok) {
    if (pathname === "/setup" || pathname === "/") {
      return finalize(NextResponse.next({ request: { headers: requestHeaders } }))
    }
    return finalize(NextResponse.rewrite(new URL("/setup", request.url), { request: { headers: requestHeaders } }))
  }

  let response = NextResponse.next({ request: { headers: requestHeaders } })
  const supabase = createServerClient<Database>(
    envStatus.env.NEXT_PUBLIC_SUPABASE_URL,
    envStatus.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value)
          response = NextResponse.next({ request: { headers: requestHeaders } })
          for (const { name, value, options } of list) response.cookies.set(name, value, options)
        },
      },
    },
  )

  // getClaims valida o JWT (e renova a sessão se necessário). Não remover.
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims ?? null

  const redirectTo = (path: string) => {
    const redirect = NextResponse.redirect(new URL(path, request.url))
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
    return finalize(redirect)
  }

  if (!claims && isProtectedPath(pathname)) {
    const next = encodeURIComponent(`${pathname}${search}`)
    return redirectTo(`/login?next=${next}`)
  }

  if (claims && (isProtectedPath(pathname) || isAuthPage(pathname))) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    const mfaPending = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2"
    if (mfaPending && !allowsPendingMfa(pathname)) {
      const next = encodeURIComponent(isAuthPage(pathname) ? "/onboarding" : `${pathname}${search}`)
      return redirectTo(`/mfa?next=${next}`)
    }
    if (!mfaPending && isAuthPage(pathname)) {
      return redirectTo("/onboarding")
    }
  }

  return finalize(response)
}

export const config = {
  matcher: [
    // Exclui assets estáticos e imagens otimizadas. robots.txt e sitemap.xml
    // passam pelo proxy: nos domínios dos sites, são os do site.
    "/((?!_next/static|_next/image|leadstudio-icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|woff2?)$).*)",
  ],
}
