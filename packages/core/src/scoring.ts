import { isSocialProfileUrl, normalizeWebsiteUrl } from "./contact"

/**
 * Score de oportunidade (0–100): quão promissor é o lead para a venda de um website.
 *
 * Versionado: alterações nos critérios exigem incrementar SCORE_VERSION; o valor é
 * persistido em `leads.score_version` para que leads antigos possam ser recalculados.
 *
 * v2: usa apenas dados que existem nas colunas do lead (site, telefone, e-mail,
 * endereço), para que a edição manual recalcule o mesmo valor. A v1 dependia de
 * avaliações do Google, que deixaram de existir com o OpenStreetMap.
 */
export const SCORE_VERSION = 2

export interface ScoreInput {
  websiteUrl: string | null
  hasPhone: boolean
  hasEmail: boolean
  hasAddress: boolean
  /** Empresa marcada como fechada na fonte recebe 0. */
  closed?: boolean
}

export type ScoreFactorKey = "no_website" | "social_only" | "has_phone" | "has_email" | "has_address" | "closed"

export interface ScoreFactor {
  key: ScoreFactorKey
  label: string
  points: number
}

export interface ScoreResult {
  score: number
  version: number
  breakdown: ScoreFactor[]
}

export const SCORE_WEIGHTS = {
  noWebsite: 50,
  socialOnly: 35,
  hasPhone: 25,
  hasEmail: 15,
  hasAddress: 10,
} as const

export function computeOpportunityScore(input: ScoreInput): ScoreResult {
  if (input.closed) {
    return {
      score: 0,
      version: SCORE_VERSION,
      breakdown: [{ key: "closed", label: "Empresa fechada", points: 0 }],
    }
  }

  const breakdown: ScoreFactor[] = []
  const website = normalizeWebsiteUrl(input.websiteUrl)

  if (!website) {
    breakdown.push({ key: "no_website", label: "Sem website", points: SCORE_WEIGHTS.noWebsite })
  } else if (isSocialProfileUrl(website)) {
    breakdown.push({ key: "social_only", label: "Apenas rede social", points: SCORE_WEIGHTS.socialOnly })
  }
  if (input.hasPhone) breakdown.push({ key: "has_phone", label: "Telefone disponível", points: SCORE_WEIGHTS.hasPhone })
  if (input.hasEmail) breakdown.push({ key: "has_email", label: "E-mail disponível", points: SCORE_WEIGHTS.hasEmail })
  if (input.hasAddress) breakdown.push({ key: "has_address", label: "Endereço conhecido", points: SCORE_WEIGHTS.hasAddress })

  const score = Math.min(100, breakdown.reduce((sum, factor) => sum + factor.points, 0))
  return { score, version: SCORE_VERSION, breakdown }
}

export type ScoreBand = "high" | "medium" | "low"

export function scoreBand(score: number): ScoreBand {
  if (score >= 70) return "high"
  if (score >= 40) return "medium"
  return "low"
}
