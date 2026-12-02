import "server-only"

import { serverEnv } from "./env"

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
export function integrationStatuses(): IntegrationStatus[] {
  const env = serverEnv()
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
    { id: "places", name: "Google Places", purpose: "Prospecção de empresas", state: "planned", stage: "Etapa 3" },
    { id: "llm", name: "Provedor de IA", purpose: "Geração de websites", state: "planned", stage: "Etapa 4" },
    { id: "hosting", name: "Domínios e publicação", purpose: "Sites publicados e SSL", state: "planned", stage: "Etapa 6" },
  ]
}
