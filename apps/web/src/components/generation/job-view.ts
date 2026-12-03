import { GENERATION_STEPS, type GenerationStep } from "@leadstudio/ai/steps"
import type { GenerationStatusEnum } from "@leadstudio/db"

/** Visão serializável de um generation_job para a interface (sem as saídas das etapas). */
export interface JobView {
  id: string
  status: GenerationStatusEnum
  completedSteps: GenerationStep[]
  errorMessage: string | null
  prototypeId: string | null
  costMicros: number
  createdAt: string
  /** "template" = modelo pronto (sem IA). */
  engine: "ai" | "template"
  /** Modelo do OpenRouter escolhido no pedido (null = padrão do worker). */
  model: string | null
}

export interface JobRowLike {
  id: string
  status: GenerationStatusEnum
  steps: unknown
  error_message: string | null
  prototype_id: string | null
  cost_micros: number
  created_at: string
  engine?: "ai" | "template" | null
  input?: unknown
}

function modelFromInput(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null
  const model = (input as { model?: unknown }).model
  return typeof model === "string" && model.length <= 120 ? model : null
}

export function toJobView(row: JobRowLike): JobView {
  const steps = typeof row.steps === "object" && row.steps !== null ? Object.keys(row.steps) : []
  return {
    id: row.id,
    status: row.status,
    completedSteps: GENERATION_STEPS.filter((s) => steps.includes(s) || (s === "persist" && row.status === "succeeded")),
    errorMessage: row.error_message,
    prototypeId: row.prototype_id,
    costMicros: Number(row.cost_micros),
    createdAt: row.created_at,
    engine: row.engine === "template" ? "template" : "ai",
    model: modelFromInput(row.input),
  }
}

export const STATUS_LABELS: Record<GenerationStatusEnum, string> = {
  queued: "Na fila",
  running: "Gerando",
  succeeded: "Concluída",
  failed: "Falhou",
  canceled: "Cancelada",
}

export const STATUS_TONES: Record<GenerationStatusEnum, "neutral" | "primary" | "success" | "danger" | "warning"> = {
  queued: "neutral",
  running: "primary",
  succeeded: "success",
  failed: "danger",
  canceled: "warning",
}

export const isActive = (status: GenerationStatusEnum) => status === "queued" || status === "running"

export function formatUsd(micros: number): string {
  return (micros / 1_000_000).toLocaleString("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2 })
}
