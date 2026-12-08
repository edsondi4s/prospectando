import "server-only"

import { type Database } from "@leadstudio/db"
import { createClient } from "@supabase/supabase-js"
import { publicEnv, serverEnv } from "../env"

/**
 * Cliente com a chave secreta (service_role) para fluxos sem usuário logado:
 * webhook e checkout do Stripe. Só chama as funções `billing_*` liberadas a
 * esse papel; nunca é usado para ler dados em nome de um usuário.
 */
export function createAdminClient() {
  const key = serverEnv().SUPABASE_SECRET_KEY
  if (!key) return null
  return createClient<Database>(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
