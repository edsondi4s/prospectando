import { safeRedirectPath } from "@leadstudio/security"
import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"

const ALLOWED_TYPES = new Set<EmailOtpType>(["signup", "email", "recovery", "invite", "email_change"])

/** Confirma links de e-mail baseados em token_hash (funciona em qualquer dispositivo). */
export async function GET(request: NextRequest) {
  const url = request.nextUrl
  const tokenHash = url.searchParams.get("token_hash")
  const type = url.searchParams.get("type") as EmailOtpType | null
  const next = safeRedirectPath(url.searchParams.get("next"), "/onboarding")

  if (tokenHash && type && ALLOWED_TYPES.has(type) && tokenHash.length <= 512) {
    const supabase = await createClient()
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) {
      return NextResponse.redirect(new URL(type === "recovery" ? "/reset-password" : next, request.url))
    }
  }
  return NextResponse.redirect(new URL("/login?error=link_invalid", request.url))
}
