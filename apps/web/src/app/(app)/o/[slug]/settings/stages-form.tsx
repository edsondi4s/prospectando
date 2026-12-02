"use client"

import { Button } from "@leadstudio/ui/button"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { useRouter } from "next/navigation"
import * as React from "react"
import { stageNameSchema } from "@/lib/lead-validation"
import { renameStageAction } from "@/server/lead-actions"

function StageRow({ orgId, stage }: { orgId: string; stage: { id: string; name: string } }) {
  const [name, setName] = React.useState(stage.name)
  const [error, setError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const inputId = `stage-${stage.id}`
  return (
    <li>
      <form
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const parsed = stageNameSchema.safeParse(name)
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Nome inválido.")
            return
          }
          setError(null)
          startTransition(async () => {
            const result = await renameStageAction({ orgId, stageId: stage.id, name: parsed.data })
            if (result.ok) {
              toast.success(result.message ?? "Estágio renomeado.")
              router.refresh()
            } else toast.error(result.error)
          })
        }}
      >
        <div className="grid flex-1 gap-1">
          <label htmlFor={inputId} className="sr-only">
            Nome do estágio {stage.name}
          </label>
          <Input
            id={inputId}
            value={name}
            maxLength={40}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${inputId}-error` : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {error ? (
            <p id={`${inputId}-error`} role="alert" className="text-xs font-medium text-danger-text">
              {error}
            </p>
          ) : null}
        </div>
        <Button type="submit" variant="secondary" loading={pending} disabled={name.trim() === stage.name}>
          Salvar
        </Button>
      </form>
    </li>
  )
}

export function StagesForm({ orgId, stages }: { orgId: string; stages: { id: string; name: string }[] }) {
  return (
    <ol className="grid gap-2">
      {stages.map((s) => (
        <StageRow key={`${s.id}-${s.name}`} orgId={orgId} stage={s} />
      ))}
    </ol>
  )
}
