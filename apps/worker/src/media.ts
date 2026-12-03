import type { PipelineDeps } from "@leadstudio/ai"
import { PexelsClient, resolveMedia } from "@leadstudio/ai/media"
import type { WorkerEnv } from "./env"

type MediaFn = NonNullable<PipelineDeps["media"]>

/**
 * Busca de fotos e vídeo no Pexels (opcional). Sem PEXELS_API_KEY, os sites
 * saem com placeholders descritivos, como antes.
 */
export function createMediaResolver(env: WorkerEnv, onWarning?: (message: string, error: unknown) => void): MediaFn | undefined {
  if (!env.PEXELS_API_KEY) return undefined
  const client = new PexelsClient({ apiKey: env.PEXELS_API_KEY })
  return (request, signal) => resolveMedia(client, request, { signal, onWarning })
}
