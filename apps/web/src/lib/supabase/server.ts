import "server-only"

import { type Database } from "@leadstudio/db"
import { createServerClient } from "@supabase/ssr"
import { cookies, headers } from "next/headers"
import { publicEnv } from "../env"
import { clientIp } from "../request"

/**
 * Client Supabase com a sessão do usuário (RLS aplicada).
 * Envia metadados da requisição usados apenas para auditoria.
 */
export async function createClient() {
  const env = publicEnv()
  const cookieStore = await cookies()
  const h = await headers()
  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options)
        } catch {
          // Chamado a partir de Server Component: o proxy renova a sessão.
        }
      },
    },
    global: {
      headers: {
        "x-client-ip": clientIp(h) ?? "",
        "x-client-user-agent": (h.get("user-agent") ?? "").slice(0, 512),
        "x-request-id": h.get("x-request-id") ?? "",
      },
    },
  })
}

export type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>
