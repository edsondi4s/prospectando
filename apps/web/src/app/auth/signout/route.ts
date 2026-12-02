import { NextResponse, type NextRequest } from "next/server"
import { logAccountEvent } from "@/lib/audit"
import { createClient } from "@/lib/supabase/server"

/** Logout via POST (formulário com proteção de origem). */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin")
  if (origin && origin !== request.nextUrl.origin) {
    return new NextResponse("Origem inválida", { status: 403 })
  }
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (data.user) {
    await logAccountEvent(supabase, "auth.signed_out")
    await supabase.auth.signOut({ scope: "local" })
  }
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 })
}
