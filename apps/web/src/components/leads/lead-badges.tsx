import { scoreBand } from "@leadstudio/core/scoring"
import type { TagColor } from "@leadstudio/db"
import { Badge } from "@leadstudio/ui/badge"
import { cn } from "@leadstudio/ui/cn"

const BAND_TONE = { high: "success", medium: "warning", low: "neutral" } as const
const BAND_LABEL = { high: "alta", medium: "média", low: "baixa" } as const

/** Score de oportunidade com faixa textual (não depende só de cor). */
export function ScoreBadge({ score, className }: { score: number; className?: string }) {
  const band = scoreBand(score)
  return (
    <Badge tone={BAND_TONE[band]} className={cn("tabular-nums", className)} title={`Oportunidade ${BAND_LABEL[band]}`}>
      <span aria-hidden>●</span>
      {score}
      <span className="sr-only"> pontos, oportunidade {BAND_LABEL[band]}</span>
    </Badge>
  )
}

export function ColorBadge({ color, children, className }: { color: TagColor; children: React.ReactNode; className?: string }) {
  return (
    <Badge tone={color} className={className}>
      {children}
    </Badge>
  )
}
