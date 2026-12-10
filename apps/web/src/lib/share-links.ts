import "server-only"
import type { Database } from "@leadstudio/db"
import type { SupabaseClient } from "@supabase/supabase-js"
import { serverEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { encryptShareToken, shareKey } from "@/lib/share-token"

type Client = SupabaseClient<Database>

/**
 * Cria um link público do protótipo (o banco confere a permissão). Com
 * SHARE_LINK_KEY, o token também é guardado cifrado para ser copiado de novo.
 */
export async function createShareLink(supabase: Client, prototypeId: string, days: 7 | 30 | null) {
  const { data, error } = await supabase.rpc("create_prototype_share_link", { p_prototype: prototypeId, p_days: days })
  const row = data?.[0]
  if (error || !row) return { ok: false as const, error }
  const key = shareKey(serverEnv().SHARE_LINK_KEY)
  if (key) {
    const { error: saveError } = await supabase.rpc("set_share_link_ciphertext", {
      p_link: row.link_id,
      p_ciphertext: encryptShareToken(row.token, row.link_id, key),
    })
    // O link funciona mesmo assim; só não poderá ser copiado de novo.
    if (saveError) logger.warn({ err: saveError, linkId: row.link_id }, "link criado sem cópia cifrada")
  }
  return { ok: true as const, token: row.token, linkId: row.link_id, expiresAt: row.expires_at }
}

/**
 * Garante um link ativo (sem prazo) que possa ser copiado de novo: o protótipo
 * já nasce pronto para mandar ao cliente. Sem SHARE_LINK_KEY não cria, porque
 * o link não poderia ser mostrado depois.
 */
export async function ensureShareLink(
  supabase: Client,
  prototypeId: string,
  links: { revoked_at: string | null; expires_at: string | null; token_ciphertext: string | null }[],
): Promise<boolean> {
  if (!shareKey(serverEnv().SHARE_LINK_KEY)) return false
  const now = Date.now()
  const usable = links.some((l) => !l.revoked_at && l.token_ciphertext && (!l.expires_at || new Date(l.expires_at).getTime() > now))
  if (usable) return false
  const r = await createShareLink(supabase, prototypeId, null)
  if (!r.ok) logger.warn({ err: r.error, prototypeId }, "não foi possível criar o link automático do protótipo")
  return r.ok
}
