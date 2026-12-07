import type { PipelineDeps } from "@leadstudio/ai"
import { createStockSources, resolveMedia, type StockSource } from "@leadstudio/ai/media"
import type { WorkerEnv } from "./env"

type MediaFn = NonNullable<PipelineDeps["media"]>

/** Busca de mídia para a organização do job. */
export type MediaResolverFor = (orgId: string) => MediaFn

/** Bancos configurados na ordem de preferência (Pexels, Unsplash). */
export function stockSources(env: WorkerEnv): StockSource[] {
  return createStockSources(env)
}

/**
 * Busca de fotos e vídeo nos bancos configurados (opcional). Sem nenhuma
 * chave, os sites saem com placeholders descritivos, como antes.
 */
export function createMediaResolver(env: WorkerEnv, onWarning?: (message: string, error: unknown) => void): MediaResolverFor | undefined {
  const sources = stockSources(env)
  if (sources.length === 0) return undefined
  return (orgId) => (request, signal) => resolveMedia(sources, request, { orgId, signal, onWarning })
}
