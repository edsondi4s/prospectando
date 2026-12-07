import "server-only"

import { createStockSources, type StockSource } from "@leadstudio/ai/media"
import type { StockProvider } from "@leadstudio/site-schema"
import { serverEnv } from "./env"

/** Bancos de fotos configurados no servidor (hoje, o Unsplash). */
export function webStockSources(timeoutMs = 8_000): StockSource[] {
  return createStockSources(serverEnv(), { timeoutMs })
}

export const sourceFor = (sources: StockSource[], provider: StockProvider | undefined) =>
  (provider ? sources.find((s) => s.provider === provider) : undefined) ?? sources[0]
