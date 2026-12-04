import "server-only"

import { createStockSources, type StockSource, type StockStore } from "@leadstudio/ai/media"
import { STOCK_MEDIA_BUCKET, type StockProvider } from "@leadstudio/site-schema"
import type { createClient } from "@/lib/supabase/server"
import { serverEnv } from "./env"

type ServerClient = Awaited<ReturnType<typeof createClient>>

/**
 * Grava a cópia do Pixabay com a sessão do usuário: a política do bucket
 * `stock-media` só deixa editores gravarem na pasta da própria organização.
 * O mesmo id gera sempre o mesmo caminho: arquivo existente conta como sucesso.
 */
function userStore(supabase: ServerClient): StockStore {
  return async (path, body, contentType) => {
    const { error } = await supabase.storage.from(STOCK_MEDIA_BUCKET).upload(path, body, { contentType, upsert: false, cacheControl: "31536000" })
    if (error && !/exists|duplicate/i.test(error.message)) throw new Error("Falha ao guardar a cópia da mídia.")
  }
}

/** Bancos configurados no servidor, na ordem de preferência (Pexels, Unsplash, Pixabay). */
export function webStockSources(supabase: ServerClient, timeoutMs = 8_000): StockSource[] {
  return createStockSources(serverEnv(), { store: userStore(supabase), timeoutMs })
}

export const sourceFor = (sources: StockSource[], provider: StockProvider | undefined, videos = false) =>
  (provider ? sources.find((s) => s.provider === provider) : undefined) ?? sources.find((s) => !videos || s.hasVideos)
