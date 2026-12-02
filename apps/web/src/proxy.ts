import { type Database } from "@leadstudio/db"
import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { buildAdminCsp, generateNonce } from "./lib/csp"
import { mapsConfig, readPublicEnv } from "./lib/env"
import { allowsPendingMfa, isAuthPage, isIndexable, isProtectedPath } from "./lib/routes"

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
  const envStatus = readPublicEnv()
  const csp = buildAdminCsp({
    nonce,
    supabaseUrl: envStatus.ok ? envStatus.env.NEXT_PUBLIC_SUPABASE_URL : undefined,
    dev,
    googleMaps: mapsConfig() !== null && /^\/o\/[^/]+\/prospecting(?:\/|$)/.test(request.nextUrl.pathname),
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
    // Exclui assets estáticos e imagens otimizadas.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|woff2?)$).*)",
  ],
}
