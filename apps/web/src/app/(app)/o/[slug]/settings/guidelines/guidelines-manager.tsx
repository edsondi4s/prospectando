"use client"

import {
  GUIDELINE_FILE_EXTENSIONS,
  GUIDELINE_LIMITS,
  GUIDELINE_SEGMENTS,
  parseSkillFile,
  SEGMENT_LABELS,
  titleFromSkillName,
  type GuidelineSegment,
} from "@leadstudio/ai/guidelines"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent } from "@leadstudio/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { BookOpenText, FileText, FileUp, Pencil, Plus, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { deleteGuidelineAction, saveGuidelineAction, setGuidelineEnabledAction } from "@/server/guideline-actions"

export interface GuidelineView {
  id: string
  title: string
  description: string | null
  content: string
  segments: GuidelineSegment[]
  enabled: boolean
  source: "text" | "file"
  sourceFilename: string | null
  updatedAt: string
  updatedBy: string | null
}

interface Draft {
  id: string | null
  title: string
  description: string
  content: string
  segments: GuidelineSegment[]
  source: "text" | "file"
  sourceFilename: string | null
}

const EMPTY_DRAFT: Draft = { id: null, title: "", description: "", content: "", segments: [], source: "text", sourceFilename: null }

const fmt = (n: number) => n.toLocaleString("pt-BR")

function draftOf(g: GuidelineView): Draft {
  return {
    id: g.id,
    title: g.title,
    description: g.description ?? "",
    content: g.content,
    segments: g.segments,
    source: g.source,
    sourceFilename: g.sourceFilename,
  }
}

function hasAllowedExtension(name: string): boolean {
  const lower = name.toLowerCase()
  return GUIDELINE_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

/** Lê o arquivo no navegador; nada é enviado até a pessoa salvar. */
async function readSkillFile(file: File): Promise<{ ok: true; draft: Partial<Draft> } | { ok: false; error: string }> {
  if (!hasAllowedExtension(file.name)) return { ok: false, error: "Envie um arquivo .md, .markdown ou .txt." }
  if (file.size > GUIDELINE_LIMITS.fileBytes) return { ok: false, error: `O arquivo passa de ${fmt(GUIDELINE_LIMITS.fileBytes / 1000)} KB.` }
  if (file.name.length > GUIDELINE_LIMITS.filename) return { ok: false, error: "O nome do arquivo é longo demais." }
  const raw = await file.text()
  if (raw.includes("\u0000")) return { ok: false, error: "O arquivo não parece ser texto." }
  const parsed = parseSkillFile(raw)
  if (!parsed.body) return { ok: false, error: "O arquivo não tem conteúdo depois do cabeçalho." }
  if (parsed.body.length > GUIDELINE_LIMITS.content) {
    return { ok: false, error: `O texto do arquivo tem ${fmt(parsed.body.length)} caracteres; o limite é ${fmt(GUIDELINE_LIMITS.content)}.` }
  }
  const fromName = parsed.name ? titleFromSkillName(parsed.name) : file.name.replace(/\.(md|markdown|txt)$/i, "")
  return {
    ok: true,
    draft: {
      title: fromName.slice(0, GUIDELINE_LIMITS.title),
      description: (parsed.description ?? "").slice(0, GUIDELINE_LIMITS.description),
      content: parsed.body,
      source: "file",
      sourceFilename: file.name,
    },
  }
}

function GuidelineEditor({ orgId, initial, onDone }: { orgId: string; initial: Draft; onDone: () => void }) {
  const [draft, setDraft] = React.useState<Draft>(initial)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [fileError, setFileError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  const fileInput = React.useRef<HTMLInputElement>(null)
  const router = useRouter()
  const prefix = initial.id ? `guideline-${initial.id}` : "guideline-new"
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const result = await readSkillFile(file)
    if (fileInput.current) fileInput.current.value = ""
    if (!result.ok) {
      setFileError(result.error)
      return
    }
    setFileError(null)
    setErrors({})
    setDraft((d) => ({
      ...d,
      ...result.draft,
      // Mantém o que a pessoa já escreveu nos campos de identificação.
      title: d.title.trim() ? d.title : (result.draft.title ?? ""),
      description: d.description.trim() ? d.description : (result.draft.description ?? ""),
    }))
    toast.success(`${file.name} carregado. Revise o texto antes de salvar.`)
  }

  const toggleSegment = (s: GuidelineSegment) =>
    set({ segments: draft.segments.includes(s) ? draft.segments.filter((x) => x !== s) : [...draft.segments, s] })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await saveGuidelineAction({
        orgId,
        id: draft.id,
        title: draft.title,
        description: draft.description,
        content: draft.content,
        segments: draft.segments,
        source: draft.source,
        sourceFilename: draft.sourceFilename,
      })
      if (result.ok) {
        toast.success(result.message ?? "Diretriz salva.")
        router.refresh()
        onDone()
      } else {
        setErrors(result.fieldErrors ?? {})
        toast.error(result.error)
      }
    })
  }

  const over = draft.content.length > GUIDELINE_LIMITS.content
  return (
    <Card>
      <CardContent className="pt-5">
        <form onSubmit={submit} className="grid gap-5" aria-label={initial.id ? "Editar diretriz" : "Nova diretriz"}>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border bg-surface-2/50 p-4">
            <div className="flex size-9 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground">
              <FileUp className="size-4" />
            </div>
            <div className="grid min-w-0 flex-1 gap-0.5">
              <p className="text-sm font-medium">Importar de um arquivo de skill</p>
              <p className="text-xs text-muted-foreground">
                .md, .markdown ou .txt até {fmt(GUIDELINE_LIMITS.fileBytes / 1000)} KB. O cabeçalho (name, description) preenche título e
                descrição. Só o texto é usado: scripts e anexos não são importados nem executados.
              </p>
            </div>
            <input
              ref={fileInput}
              id={`${prefix}-file`}
              type="file"
              accept={[...GUIDELINE_FILE_EXTENSIONS, "text/markdown", "text/plain"].join(",")}
              className="sr-only"
              aria-label="Arquivo de skill"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
              <FileUp /> Escolher arquivo
            </Button>
            {fileError ? (
              <p role="alert" className="w-full text-xs font-medium text-danger-text">
                {fileError}
              </p>
            ) : null}
            {draft.source === "file" && draft.sourceFilename ? (
              <p className="flex w-full items-center gap-2 text-xs text-muted-foreground">
                <FileText className="size-3.5" /> Origem: <span className="font-medium text-foreground">{draft.sourceFilename}</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground"
                  onClick={() => set({ source: "text", sourceFilename: null })}
                  aria-label="Desvincular arquivo (o texto continua)"
                >
                  <X className="size-3" /> desvincular
                </button>
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${prefix}-title`} label="Título" error={errors.title}>
              {(p) => <Input {...p} value={draft.title} maxLength={GUIDELINE_LIMITS.title} onChange={(e) => set({ title: e.target.value })} />}
            </Field>
            <Field id={`${prefix}-description`} label="Descrição (opcional)" error={errors.description}>
              {(p) => (
                <Input
                  {...p}
                  value={draft.description}
                  maxLength={GUIDELINE_LIMITS.description}
                  placeholder="Para que serve esta diretriz"
                  onChange={(e) => set({ description: e.target.value })}
                />
              )}
            </Field>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Aplicar a</legend>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border px-3 py-1 text-xs has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-text">
                <input type="checkbox" className="sr-only" checked={draft.segments.length === 0} onChange={() => set({ segments: [] })} />
                Todos os segmentos
              </label>
              {GUIDELINE_SEGMENTS.map((s) => (
                <label
                  key={s}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border px-3 py-1 text-xs has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-text has-focus-visible:ring-2 has-focus-visible:ring-ring"
                >
                  <input type="checkbox" className="sr-only" checked={draft.segments.includes(s)} onChange={() => toggleSegment(s)} />
                  {SEGMENT_LABELS[s]}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">O segmento é identificado pela IA a partir dos dados do lead.</p>
          </fieldset>

          <Field
            id={`${prefix}-content`}
            label="Diretriz"
            error={errors.content}
            aside={
              <span className={over ? "text-xs font-medium text-danger-text" : "text-xs text-muted-foreground tabular-nums"}>
                {fmt(draft.content.length)} / {fmt(GUIDELINE_LIMITS.content)}
              </span>
            }
            description="Escreva como a IA deve pensar o site: estilo visual, tom de voz, estrutura de páginas, o que evitar. Markdown é aceito."
          >
            {(p) => (
              <Textarea
                {...p}
                value={draft.content}
                rows={14}
                className="min-h-64 font-mono text-[13px] leading-relaxed"
                placeholder={"Ex.: Use no máximo duas fontes. Prefira fotos de pessoas reais atendendo clientes.\nEvite termos como \"soluções\" e \"excelência\"."}
                onChange={(e) => set({ content: e.target.value })}
              />
            )}
          </Field>

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending} disabled={over}>
              {initial.id ? "Salvar alterações" : "Salvar diretriz"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function DeleteGuideline({ orgId, guideline }: { orgId: string; guideline: GuidelineView }) {
  const [open, setOpen] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="danger-ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Excluir ${guideline.title}`}>
        <Trash2 /> Excluir
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Excluir diretriz?</DialogTitle>
          <DialogDescription>
            “{guideline.title}” deixa de ser usada nas próximas gerações. Protótipos já gerados não mudam. Para só pausar, desative a diretriz.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancelar</Button>
          </DialogClose>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await deleteGuidelineAction({ orgId, id: guideline.id })
                if (result.ok) {
                  toast.success(result.message ?? "Diretriz excluída.")
                  setOpen(false)
                  router.refresh()
                } else toast.error(result.error)
              })
            }
          >
            Excluir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EnabledSwitch({ orgId, guideline }: { orgId: string; guideline: GuidelineView }) {
  const [pending, startTransition] = React.useTransition()
  const [checked, setChecked] = React.useState(guideline.enabled)
  const router = useRouter()
  const id = `guideline-enabled-${guideline.id}`
  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        checked={checked}
        disabled={pending}
        onCheckedChange={(next) => {
          setChecked(next)
          startTransition(async () => {
            const result = await setGuidelineEnabledAction({ orgId, id: guideline.id, enabled: next })
            if (result.ok) {
              toast.success(result.message ?? "Diretriz atualizada.")
              router.refresh()
            } else {
              setChecked(!next)
              toast.error(result.error)
            }
          })
        }}
      />
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {checked ? "Ativa" : "Desativada"}
      </label>
    </div>
  )
}

function GuidelineItem({
  orgId,
  guideline,
  canManage,
  onEdit,
}: {
  orgId: string
  guideline: GuidelineView
  canManage: boolean
  onEdit: () => void
}) {
  const g = guideline
  return (
    <li>
      <Card className={g.enabled ? undefined : "opacity-75"}>
        <CardContent className="grid gap-3 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid min-w-0 gap-1">
              <h3 className="text-sm font-semibold text-balance">{g.title}</h3>
              {g.description ? <p className="text-sm text-muted-foreground">{g.description}</p> : null}
            </div>
            {canManage ? (
              <EnabledSwitch key={`${g.id}-${String(g.enabled)}`} orgId={orgId} guideline={g} />
            ) : (
              <Badge tone={g.enabled ? "success" : "neutral"}>{g.enabled ? "Ativa" : "Desativada"}</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {g.source === "file" ? (
              <Badge tone="violet">
                <FileText /> {g.sourceFilename ?? "Arquivo"}
              </Badge>
            ) : (
              <Badge>Texto</Badge>
            )}
            {g.segments.length === 0 ? (
              <Badge tone="primary">Todos os segmentos</Badge>
            ) : (
              g.segments.map((s) => (
                <Badge key={s} tone="primary">
                  {SEGMENT_LABELS[s]}
                </Badge>
              ))
            )}
            <span className="text-xs text-muted-foreground tabular-nums">{fmt(g.content.length)} caracteres</span>
          </div>
          <details className="group rounded-md border border-border">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground select-none hover:text-foreground">
              Ver texto que a IA lê
            </summary>
            <pre className="max-h-80 overflow-auto border-t border-border px-3 py-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
              {g.content}
            </pre>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Atualizada em {new Date(g.updatedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
              {g.updatedBy ? ` por ${g.updatedBy}` : ""}
            </p>
            {canManage ? (
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={onEdit}>
                  <Pencil /> Editar
                </Button>
                <DeleteGuideline orgId={orgId} guideline={g} />
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </li>
  )
}

export function GuidelinesManager({ orgId, canManage, guidelines }: { orgId: string; canManage: boolean; guidelines: GuidelineView[] }) {
  /** null = fechado; "new" = criando; id = editando. */
  const [editing, setEditing] = React.useState<string | null>(null)
  const active = guidelines.filter((g) => g.enabled)
  const activeChars = active.reduce((n, g) => n + g.content.length, 0)
  const pct = Math.min(100, Math.round((activeChars / GUIDELINE_LIMITS.activeTotal) * 100))
  const atLimit = guidelines.length >= GUIDELINE_LIMITS.perOrganization

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              {active.length} {active.length === 1 ? "diretriz ativa" : "diretrizes ativas"} de {guidelines.length}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {fmt(activeChars)} / {fmt(GUIDELINE_LIMITS.activeTotal)} caracteres
            </span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-surface-2"
            role="meter"
            aria-label="Tamanho total das diretrizes ativas"
            aria-valuemin={0}
            aria-valuemax={GUIDELINE_LIMITS.activeTotal}
            aria-valuenow={activeChars}
          >
            <div className={pct >= 90 ? "h-full bg-warning" : "h-full bg-primary"} style={{ width: `${pct}%` }} />
          </div>
        </div>
        {canManage && editing !== "new" ? (
          <Button onClick={() => setEditing("new")} disabled={atLimit} title={atLimit ? "Limite de 30 diretrizes atingido" : undefined}>
            <Plus /> Nova diretriz
          </Button>
        ) : null}
      </div>

      {canManage && editing === "new" ? <GuidelineEditor orgId={orgId} initial={EMPTY_DRAFT} onDone={() => setEditing(null)} /> : null}

      {guidelines.length === 0 && editing !== "new" ? (
        <EmptyState
          className="rounded-xl border border-dashed border-border"
          icon={<BookOpenText />}
          title="Nenhuma diretriz ainda"
          description={
            canManage
              ? "Escreva orientações ou importe um arquivo de skill (.md) para guiar a IA na criação dos protótipos."
              : "Administradores e gestores podem cadastrar orientações para a IA seguir ao criar protótipos."
          }
          action={
            canManage ? (
              <Button variant="secondary" onClick={() => setEditing("new")}>
                <Plus /> Criar a primeira
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="grid gap-3" aria-label="Diretrizes">
          {guidelines.map((g) =>
            canManage && editing === g.id ? (
              <li key={g.id}>
                <GuidelineEditor orgId={orgId} initial={draftOf(g)} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <GuidelineItem key={g.id} orgId={orgId} guideline={g} canManage={canManage} onEdit={() => setEditing(g.id)} />
            ),
          )}
        </ul>
      )}
    </div>
  )
}
