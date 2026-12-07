import "server-only"

import { createStockSources, type StockSource } from "@leadstudio/ai/media"
import type { StockProvider } from "@leadstudio/site-schema"
import { serverEnv } from "./env"

/** Bancos configurados no servidor, na ordem de preferência (Pexels, Unsplash). */
export function webStockSources(timeoutMs = 8_000): StockSource[] {
  return createStockSources(serverEnv(), { timeoutMs })
}

export const sourceFor = (sources: StockSource[], provider: StockProvider | undefined, videos = false) =>
  (provider ? sources.find((s) => s.provider === provider) : undefined) ?? sources.find((s) => !videos || s.hasVideos)
