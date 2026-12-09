import { safeRedirectPath } from "@leadstudio/security"
import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"

/** Troca o código PKCE por sessão (links gerados com redirectTo/emailRedirectTo). */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const next = safeRedirectPath(request.nextUrl.searchParams.get("next"), "/onboarding")
  if (code && code.length <= 512) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL(next, request.url))
    // O Supabase já validou o e-mail antes do redirect; a troca falha quando o link
    // é aberto em outro aparelho (sem o code_verifier do navegador do cadastro).
    return NextResponse.redirect(new URL("/login?error=code_unverified", request.url))
  }
  return NextResponse.redirect(new URL("/login?error=link_invalid", request.url))
}
