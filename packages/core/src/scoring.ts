import { isSocialProfileUrl, normalizeWebsiteUrl } from "./contact"

/**
 * Score de oportunidade (0–100): quão promissor é o lead para a venda de um website.
 *
 * Versionado: alterações nos critérios exigem incrementar SCORE_VERSION; o valor é
 * persistido em `leads.score_version` para que leads antigos possam ser recalculados.
 */
export const SCORE_VERSION = 1

export interface ScoreInput {
  websiteUrl: string | null
  hasPhone: boolean
  rating: number | null
  ratingsCount: number | null
  /** Status operacional informado pelo provedor; empresas fechadas recebem 0. */
  businessStatus?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | null
}

export type ScoreFactorKey =
  | "no_website"
  | "social_only"
  | "has_phone"
  | "rating"
  | "reviews"
  | "closed"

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
  noWebsite: 45,
  socialOnly: 35,
  hasPhone: 15,
  ratingHigh: 20, // ≥ 4,5
  ratingGood: 12, // ≥ 4,0
  reviewsMany: 20, // ≥ 100
  reviewsSome: 12, // ≥ 30
  reviewsFew: 6, // ≥ 10
} as const

export function computeOpportunityScore(input: ScoreInput): ScoreResult {
  if (input.businessStatus === "CLOSED_PERMANENTLY" || input.businessStatus === "CLOSED_TEMPORARILY") {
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

  if (input.hasPhone) {
    breakdown.push({ key: "has_phone", label: "Telefone disponível", points: SCORE_WEIGHTS.hasPhone })
  }

  if (input.rating !== null && input.rating >= 4.5) {
    breakdown.push({ key: "rating", label: "Avaliação ≥ 4,5", points: SCORE_WEIGHTS.ratingHigh })
  } else if (input.rating !== null && input.rating >= 4) {
    breakdown.push({ key: "rating", label: "Avaliação ≥ 4,0", points: SCORE_WEIGHTS.ratingGood })
  }

  const reviews = input.ratingsCount ?? 0
  if (reviews >= 100) {
    breakdown.push({ key: "reviews", label: "100+ avaliações", points: SCORE_WEIGHTS.reviewsMany })
  } else if (reviews >= 30) {
    breakdown.push({ key: "reviews", label: "30+ avaliações", points: SCORE_WEIGHTS.reviewsSome })
  } else if (reviews >= 10) {
    breakdown.push({ key: "reviews", label: "10+ avaliações", points: SCORE_WEIGHTS.reviewsFew })
  }

  const score = Math.min(100, breakdown.reduce((sum, factor) => sum + factor.points, 0))
  return { score, version: SCORE_VERSION, breakdown }
}

export type ScoreBand = "high" | "medium" | "low"

export function scoreBand(score: number): ScoreBand {
  if (score >= 70) return "high"
  if (score >= 40) return "medium"
  return "low"
}
