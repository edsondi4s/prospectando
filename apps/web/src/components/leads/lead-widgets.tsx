"use client"

import type { TagColor } from "@leadstudio/db"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { Check, Plus, RotateCcw, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import type { ActionResult } from "@/lib/action"
import { noteSchema, reminderSchema, tagNameSchema } from "@/lib/lead-validation"
import {
  addNoteAction,
  addTagAction,
  createReminderAction,
  deleteLeadAction,
  deleteLeadPermanentlyAction,
  deleteNoteAction,
  moveCardAction,
  removeTagAction,
  restoreLeadAction,
  setLeadOwnerAction,
  toggleReminderAction,
  updateLeadAction,
} from "@/server/lead-actions"
import type { LeadFormInput } from "@/lib/lead-validation"
import { ColorBadge } from "./lead-badges"
import { LeadForm } from "./lead-form"

/** Executa uma action com feedback padronizado (toast) e estado de carregamento. */
function useRun() {
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const run = <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (data: T) => void) =>
    startTransition(async () => {
      const result = await fn()
      if (result.ok) {
        if (result.message) toast.success(result.message)
        onOk?.(result.data)
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  return { pending, run }
}

export function LeadEditForm({ orgId, leadId, values, readOnly }: { orgId: string; leadId: string; values: LeadFormInput; readOnly: boolean }) {
  const router = useRouter()
  return (
    <LeadForm
      defaultValues={values}
      submitLabel="Salvar alterações"
      requireDirty
      readOnly={readOnly}
      action={(v) => updateLeadAction({ orgId, leadId, values: v })}
      onSuccess={(_, message) => {
        toast.success(message ?? "Lead atualizado.")
        router.refresh()
      }}
    />
  )
}

export function StageSelect({
  orgId,
  cardId,
  stageId,
  stages,
  disabled,
}: {
  orgId: string
  cardId: string
  stageId: string
  stages: { id: string; name: string }[]
  disabled: boolean
}) {
  const { pending, run } = useRun()
  const [value, setValue] = React.useState(stageId)
  const [prevStageId, setPrevStageId] = React.useState(stageId)
  if (prevStageId !== stageId) {
    setPrevStageId(stageId)
    setValue(stageId)
  }
  return (
    <NativeSelect
      aria-label="Estágio no pipeline"
      value={value}
      disabled={disabled || pending}
      onChange={(e) => {
        const next = e.target.value
        setValue(next)
        run(() => moveCardAction({ orgId, cardId, stageId: next, beforeId: null, afterId: null }))
      }}
    >
      {stages.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </NativeSelect>
  )
}

export function OwnerSelect({
  orgId,
  leadId,
  ownerId,
  members,
}: {
  orgId: string
  leadId: string
  ownerId: string | null
  members: { userId: string; name: string }[]
}) {
  const { pending, run } = useRun()
  return (
    <NativeSelect
      aria-label="Responsável"
      value={ownerId ?? ""}
      disabled={pending}
      onChange={(e) => run(() => setLeadOwnerAction({ orgId, leadId, ownerId: e.target.value || null }))}
    >
      <option value="">Sem responsável</option>
      {members.map((m) => (
        <option key={m.userId} value={m.userId}>
          {m.name}
        </option>
      ))}
    </NativeSelect>
  )
}

export function TagEditor({
  orgId,
  leadId,
  tags,
  suggestions,
  canEdit,
}: {
  orgId: string
  leadId: string
  tags: { id: string; name: string; color: TagColor }[]
  suggestions: string[]
  canEdit: boolean
}) {
  const { pending, run } = useRun()
  const [name, setName] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const listId = React.useId()

  return (
    <div className="grid gap-3">
      <ul className="flex flex-wrap gap-1.5" aria-label="Tags do lead">
        {tags.length === 0 ? <li className="text-sm text-muted-foreground">Nenhuma tag.</li> : null}
        {tags.map((t) => (
          <li key={t.id}>
            <ColorBadge color={t.color} className="pr-1">
              {t.name}
              {canEdit ? (
                <button
                  type="button"
                  className="ml-0.5 rounded-full p-0.5 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  aria-label={`Remover tag ${t.name}`}
                  disabled={pending}
                  onClick={() => run(() => removeTagAction({ orgId, leadId, tagId: t.id }))}
                >
                  <X />
                </button>
              ) : null}
            </ColorBadge>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const parsed = tagNameSchema.safeParse(name)
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "Tag inválida.")
              return
            }
            setError(null)
            run(() => addTagAction({ orgId, leadId, name: parsed.data }), () => setName(""))
          }}
        >
          <div className="grid flex-1 gap-1">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Adicionar tag"
              aria-label="Nova tag"
              aria-invalid={error ? true : undefined}
              list={listId}
              maxLength={32}
            />
            <datalist id={listId}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            {error ? (
              <p role="alert" className="text-xs font-medium text-danger-text">
                {error}
              </p>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" size="icon" aria-label="Adicionar tag" loading={pending}>
            <Plus />
          </Button>
        </form>
      ) : null}
    </div>
  )
}

export function NoteComposer({ orgId, leadId }: { orgId: string; leadId: string }) {
  const { pending, run } = useRun()
  const [body, setBody] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const parsed = noteSchema.safeParse(body)
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Nota inválida.")
          return
        }
        setError(null)
        run(() => addNoteAction({ orgId, leadId, body: parsed.data }), () => setBody(""))
      }}
    >
      <Field id="note-body" label="Nova nota" error={error ?? undefined}>
        {(p) => <Textarea {...p} rows={3} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={pending}>
          Adicionar nota
        </Button>
      </div>
    </form>
  )
}

export function DeleteNoteButton({ orgId, noteId }: { orgId: string; noteId: string }) {
  const { pending, run } = useRun()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Excluir nota"
      loading={pending}
      onClick={() => run(() => deleteNoteAction({ orgId, noteId }))}
    >
      <Trash2 />
    </Button>
  )
}

function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ReminderComposer({
  orgId,
  leadId,
  members,
  currentUserId,
  canAssignOthers,
}: {
  orgId: string
  leadId: string
  members: { userId: string; name: string }[]
  currentUserId: string
  canAssignOthers: boolean
}) {
  const { pending, run } = useRun()
  const [when, setWhen] = React.useState("")
  const [note, setNote] = React.useState("")
  const [userId, setUserId] = React.useState(currentUserId)
  const [errors, setErrors] = React.useState<{ when?: string; note?: string }>({})


  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const date = new Date(when)
        const parsed = reminderSchema.safeParse({
          remindAt: Number.isNaN(date.getTime()) ? "" : date.toISOString(),
          note,
        })
        if (!parsed.success) {
          const next: { when?: string; note?: string } = {}
          for (const issue of parsed.error.issues) {
            if (issue.path[0] === "remindAt") next.when = "Informe data e hora."
            if (issue.path[0] === "note") next.note = issue.message
          }
          setErrors(next)
          return
        }
        setErrors({})
        run(() => createReminderAction({ orgId, leadId, userId, ...parsed.data }), () => setNote(""))
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="reminder-when" label="Quando" error={errors.when}>
          {(p) => (
            <Input
              {...p}
              type="datetime-local"
              value={when}
              min={toLocalInput(new Date())}
              onChange={(e) => setWhen(e.target.value)}
              suppressHydrationWarning
            />
          )}
        </Field>
        {canAssignOthers ? (
          <Field id="reminder-user" label="Para">
            {(p) => (
              <NativeSelect {...p} value={userId} onChange={(e) => setUserId(e.target.value)}>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === currentUserId ? `${m.name} (você)` : m.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
      </div>
      <Field id="reminder-note" label="Lembrete" error={errors.note}>
        {(p) => <Input {...p} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: Ligar para apresentar o protótipo" />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" size="sm" variant="secondary" loading={pending}>
          Criar lembrete
        </Button>
      </div>
    </form>
  )
}

export function ReminderToggle({ orgId, reminderId, done, label }: { orgId: string; reminderId: string; done: boolean; label: string }) {
  const { pending, run } = useRun()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={done ? `Reabrir lembrete: ${label}` : `Concluir lembrete: ${label}`}
      aria-pressed={done}
      loading={pending}
      onClick={() => run(() => toggleReminderAction({ orgId, reminderId, done: !done }))}
    >
      {done ? <RotateCcw /> : <Check />}
    </Button>
  )
}

/**
 * Excluir lead: mover para a lixeira (reversível, mantém o site) ou excluir
 * definitivamente junto com os sites ligados a ele (exige confirmação).
 */
export function DeleteLeadButton({
  orgId,
  leadId,
  slug,
  name,
  sites = 0,
  trashed = false,
  compact = false,
}: {
  orgId: string
  leadId: string
  slug: string
  name: string
  /** Quantidade de sites (protótipos) ligados ao lead. */
  sites?: number
  /** Lead já está na lixeira: só a exclusão definitiva faz sentido. */
  trashed?: boolean
  /** Botão só com ícone (listas). */
  compact?: boolean
}) {
  const { pending, run } = useRun()
  const router = useRouter()
  const [confirmed, setConfirmed] = React.useState(false)
  const confirmId = React.useId()
  const sitesText = sites === 0 ? "" : sites === 1 ? " e o site criado para ele" : ` e os ${String(sites)} sites criados para ele`
  return (
    <Dialog onOpenChange={(open) => !open && setConfirmed(false)}>
      <DialogTrigger asChild>
        {compact ? (
          <Button variant="danger-ghost" size="icon-sm" aria-label={`Excluir ${name}`} className="relative z-10">
            <Trash2 aria-hidden />
          </Button>
        ) : (
          <Button variant="danger-ghost" size="sm">
            <Trash2 aria-hidden /> {trashed ? "Excluir definitivamente" : "Excluir"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Excluir &ldquo;{name}&rdquo;?</DialogTitle>
          <DialogDescription>
            {trashed
              ? `A exclusão definitiva apaga o lead, o histórico${sitesText}. Não dá para desfazer.`
              : `Mova para a lixeira (dá para restaurar depois) ou exclua definitivamente o lead, o histórico${sitesText}.`}
          </DialogDescription>
        </DialogHeader>
        <label htmlFor={confirmId} className="flex items-start gap-3 rounded-md border border-border bg-surface-2/50 p-3 text-sm">
          <input
            id={confirmId}
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--danger)]"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            Entendo que a exclusão definitiva {sites > 0 ? "também apaga o site, as versões e os links compartilhados" : "não pode ser desfeita"}.
          </span>
        </label>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">Cancelar</Button>
          </DialogClose>
          {trashed ? null : (
            <Button
              variant="secondary"
              loading={pending}
              onClick={() => run(() => deleteLeadAction({ orgId, leadId }), () => router.push(`/o/${slug}/leads`))}
            >
              Mover para a lixeira
            </Button>
          )}
          <Button
            variant="danger"
            loading={pending}
            disabled={!confirmed}
            onClick={() => run(() => deleteLeadPermanentlyAction({ orgId, leadId }), () => router.push(`/o/${slug}/leads`))}
          >
            Excluir definitivamente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function RestoreLeadButton({ orgId, leadId }: { orgId: string; leadId: string }) {
  const { pending, run } = useRun()
  return (
    <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => restoreLeadAction({ orgId, leadId }))}>
      <RotateCcw aria-hidden /> Restaurar
    </Button>
  )
}

export function DoNotContactBadge() {
  return <Badge tone="danger">Não contatar</Badge>
}
