import "server-only"

import { mapsConfig, serverEnv } from "./env"
import { getGeneratorStatus } from "./generation"

export type IntegrationState = "configured" | "not_configured" | "planned"

export interface IntegrationStatus {
  id: string
  name: string
  purpose: string
  state: IntegrationState
  stage?: string
}

/**
 * Estado real das integrações externas, derivado da configuração do servidor.
 * Nenhum valor secreto é exposto — apenas se está configurado.
 */
export async function integrationStatuses(): Promise<IntegrationStatus[]> {
  const env = serverEnv()
  // A chave do LLM fica só no worker: o estado vem do heartbeat que ele publica.
  const generator = await getGeneratorStatus()
  return [
    { id: "supabase", name: "Supabase", purpose: "Banco de dados, autenticação e armazenamento", state: "configured" },
    {
      id: "redis",
      name: "Redis",
      purpose: "Rate limiting distribuído e filas de processamento",
      state: env.REDIS_URL ? "configured" : "not_configured",
    },
    {
      id: "email",
      name: "E-mail transacional",
      purpose: "Envio de convites da organização",
      state: env.EMAIL_PROVIDER ? "configured" : "not_configured",
    },
    {
      id: "places",
      name: "Google Places",
      purpose: "Prospecção de empresas",
      state: env.GOOGLE_PLACES_API_KEY ? "configured" : "not_configured",
    },
    {
      id: "maps",
      name: "Google Maps (mapa)",
      purpose: "Mapa da prospecção (opcional)",
      state: mapsConfig() ? "configured" : "not_configured",
    },
    {
      id: "llm",
      name: "Worker de IA",
      purpose: "Geração de websites (worker com provedor de IA configurado)",
      state: generator.online && generator.ai ? "configured" : "not_configured",
    },
    { id: "hosting", name: "Domínios e publicação", purpose: "Sites publicados e SSL", state: "planned", stage: "Etapa 6" },
  ]
}
