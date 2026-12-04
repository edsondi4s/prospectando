import type { StockProvider } from "@leadstudio/site-schema"

/** Candidato da busca nos bancos de mídia, como chega ao navegador. */
export interface StockHit {
  provider: StockProvider
  id: string
  /** Prévia temporária (só para a escolha). */
  preview: string
  previewVideo?: string
  width: number
  height: number
  creditName: string
}

export interface StockChoice {
  provider: StockProvider
  label: string
}
