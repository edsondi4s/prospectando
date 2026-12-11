"use client"

import type { TagColor } from "@leadstudio/db"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@leadstudio/ui/dropdown-menu"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { ArrowLeft, ArrowRight, Check, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { stageNameSchema } from "@/lib/lead-validation"
import { createStageAction, deleteStageAction, reorderStagesAction, updateStageAction } from "@/server/lead-actions"

export interface ManagedStage {
  id: string
  name: string
  color: TagColor
  total: number
  /** "Novo lead": todo lead novo entra nela, não sai do primeiro lugar nem pode ser excluída. */
  fixed: boolean
}

export const MAX_STAGES = 20

const COLORS: { value: TagColor; label: string; swatch: string }[] = [
  { value: "neutral", label: "Cinza", swatch: "bg-muted-foreground" },
  { value: "primary", label: "Cor da marca", swatch: "bg-primary" },
  { value: "violet", label: "Roxo", swatch: "bg-violet-500" },
  { value: "warning", label: "Âmbar", swatch: "bg-warning" },
  { value: "success", label: "Verde", swatch: "bg-success" },
  { value: "danger", label: "Vermelho", swatch: "bg-danger" },
]

function StageFormDialog({
  open,
  onOpenChange,
  orgId,
  stage,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  /** Sem etapa = criar uma nova. */
  stage?: ManagedStage
}) {
  const [pending, setPending] = React.useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        {/* O formulário só existe com a janela aberta: cada abertura começa do zero. */}
        <StageForm orgId={orgId} stage={stage} onDone={() => onOpenChange(false)} onPending={setPending} />
      </DialogContent>
    </Dialog>
  )
}

function StageForm({
  orgId,
  stage,
  onDone,
  onPending,
}: {
  orgId: string
  stage?: ManagedStage
  onDone: () => void
  onPending: (pending: boolean) => void
}) {
  const router = useRouter()
  const [name, setName] = React.useState(stage?.name ?? "")
  const [color, setColor] = React.useState<TagColor>(stage?.color ?? "neutral")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  React.useEffect(() => onPending(pending), [pending, onPending])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = stageNameSchema.safeParse(name)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Nome inválido.")
      return
    }
    setError(null)
    startTransition(async () => {
      const result = stage
        ? await updateStageAction({ orgId, stageId: stage.id, name: parsed.data, color })
        : await createStageAction({ orgId, name: parsed.data, color })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.message ?? (stage ? "Etapa atualizada." : "Etapa criada."))
      onDone()
      router.refresh()
    })
  }

  return (
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{stage ? "Editar etapa" : "Nova etapa"}</DialogTitle>
            <DialogDescription>
              {stage ? "Mude o nome ou a cor da etapa. Os leads dela continuam onde estão." : "A etapa entra no fim do pipeline. Depois dá para mudar a ordem."}
            </DialogDescription>
          </DialogHeader>
          <Field id="stage-name" label="Nome da etapa" error={error ?? undefined}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={40}
                autoFocus
                placeholder="Ex.: Contato feito"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Cor</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor da etapa">
              {COLORS.map((c) => {
                const selected = c.value === color
                return (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setColor(c.value)}
                    className={cn(
                      "grid size-9 place-items-center rounded-full border-2 border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      selected && "border-foreground",
                    )}
                  >
                    <span className={cn("grid size-6 place-items-center rounded-full text-white", c.swatch)}>
                      {selected ? <Check className="size-3.5" aria-hidden /> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={pending} onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              {stage ? "Salvar" : "Criar etapa"}
            </Button>
          </DialogFooter>
        </form>
  )
}

function DeleteStageDialog({
  open,
  onOpenChange,
  orgId,
  stage,
  stages,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  stage: ManagedStage
  stages: ManagedStage[]
}) {
  const router = useRouter()
  const targets = stages.filter((s) => s.id !== stage.id)
  const [chosen, setTarget] = React.useState<string | null>(null)
  // Sem escolha (ou escolha que deixou de existir), usa a primeira etapa da lista.
  const target = chosen && targets.some((t) => t.id === chosen) ? chosen : (targets[0]?.id ?? "")
  const [pending, startTransition] = React.useTransition()
  const hasLeads = stage.total > 0

  const confirm = () => {
    startTransition(async () => {
      const result = await deleteStageAction({ orgId, stageId: stage.id, targetId: hasLeads ? target : null })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.message ?? "Etapa excluída.")
      onOpenChange(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir a etapa “{stage.name}”?</DialogTitle>
          <DialogDescription>
            {hasLeads
              ? `Ela tem ${stage.total} ${stage.total === 1 ? "lead" : "leads"}. Escolha para qual etapa ${stage.total === 1 ? "ele vai" : "eles vão"}; a mudança fica no histórico de cada lead.`
              : "A etapa está vazia. Nenhum lead será afetado."}
          </DialogDescription>
        </DialogHeader>
        {hasLeads ? (
          <Field id="stage-target" label="Mover os leads para">
            {(props) => (
              <NativeSelect {...props} value={target} onChange={(e) => setTarget(e.target.value)}>
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
            Manter etapa
          </Button>
          <Button variant="danger" loading={pending} disabled={hasLeads && !target} onClick={confirm}>
            Excluir etapa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Menu de cada coluna: editar, mover para os lados e excluir. */
export function StageMenu({ orgId, stage, stages }: { orgId: string; stage: ManagedStage; stages: ManagedStage[] }) {
  const router = useRouter()
  const [editing, setEditing] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const index = stages.findIndex((s) => s.id === stage.id)
  // "Novo lead" fica sempre em primeiro: as outras não passam para antes dela.
  const canLeft = !stage.fixed && index > 1
  const canRight = !stage.fixed && index < stages.length - 1

  const move = (delta: -1 | 1) => {
    const ids = stages.map((s) => s.id)
    const [item] = ids.splice(index, 1)
    if (!item) return
    ids.splice(index + delta, 0, item)
    startTransition(async () => {
      const result = await reorderStagesAction({ orgId, ids })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      router.refresh()
    })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Opções da etapa ${stage.name}`} disabled={pending}>
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil aria-hidden /> Editar etapa
          </DropdownMenuItem>
          {canLeft ? (
            <DropdownMenuItem onSelect={() => move(-1)}>
              <ArrowLeft aria-hidden /> Mover para a esquerda
            </DropdownMenuItem>
          ) : null}
          {canRight ? (
            <DropdownMenuItem onSelect={() => move(1)}>
              <ArrowRight aria-hidden /> Mover para a direita
            </DropdownMenuItem>
          ) : null}
          {!stage.fixed ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDeleting(true)} className="text-danger-text">
                <Trash2 aria-hidden /> Excluir etapa
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <StageFormDialog open={editing} onOpenChange={setEditing} orgId={orgId} stage={stage} />
      {!stage.fixed ? <DeleteStageDialog open={deleting} onOpenChange={setDeleting} orgId={orgId} stage={stage} stages={stages} /> : null}
    </>
  )
}

/** Coluna tracejada no fim do quadro para criar uma etapa. */
export function AddStageColumn({ orgId, count }: { orgId: string; count: number }) {
  const [open, setOpen] = React.useState(false)
  const full = count >= MAX_STAGES
  return (
    <li className="flex h-full w-72 shrink-0">
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={full}
        className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary-soft/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border disabled:hover:bg-transparent"
      >
        <Plus className="size-5" aria-hidden />
        {full ? `Limite de ${MAX_STAGES} etapas` : "Adicionar etapa"}
      </button>
      <StageFormDialog open={open} onOpenChange={setOpen} orgId={orgId} />
    </li>
  )
}
