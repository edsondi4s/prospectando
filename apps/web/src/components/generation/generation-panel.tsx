"use client"

import { GENERATION_STEPS, STEP_LABELS } from "@leadstudio/ai/steps"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Spinner } from "@leadstudio/ui/spinner"
import { toast } from "@leadstudio/ui/toaster"
import { BookOpenText, Check, Circle, ExternalLink, LayoutTemplate, RotateCcw, Sparkles, X } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { createClient } from "@/lib/supabase/client"
import { cancelGenerationAction, createStarterSiteAction, requestGenerationAction, retryGenerationAction } from "@/server/generation-actions"
import { formatUsd, isActive, STATUS_LABELS, STATUS_TONES, toJobView, type JobRowLike, type JobView } from "./job-view"

interface Props {
  orgId: string
  slug: string
  leadId: string
  job: JobView | null
  canRequest: boolean
  /** Worker online e com IA configurada. */
  generatorAvailable: boolean
  budget: { usedMicros: number; budgetMicros: number } | null
  leadDeleted: boolean
  /** Diretrizes de IA ativas na organização. */
  activeGuidelines: number
  /** Por que a IA está indisponível e como resolver (só para quem pode gerar). */
  generatorProblem?: string | null
  /** Modelos do OpenRouter para escolher (null = provedor sem escolha de modelo). */
  modelChoice?: ModelChoice | null
}

export interface ModelChoice {
  /** Modelo padrão do worker (OPENROUTER_MODEL). */
  defaultModel: string | null
  models: { id: string; name: string; free: boolean; inputPerMillion: number; outputPerMillion: number }[]
  recommended: { id: string; why: string }[]
}

const CUSTOM = "__custom"
const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,80}$/i
const usd = (n: number) => (n === 0 ? "grátis" : `US$ ${n < 1 ? n.toFixed(2) : n.toFixed(n < 10 ? 2 : 0)}`)

function storedModel(orgId: string, choice: ModelChoice): string {
  let stored = ""
  try {
    stored = window.localStorage.getItem(`leadstudio:model:${orgId}`) ?? ""
  } catch {
    return ""
  }
  // Modelo lembrado que saiu do catálogo (ex.: não gera texto) volta ao padrão.
  if (stored && stored !== "openrouter/free" && choice.models.length > 0 && !choice.models.some((m) => m.id === stored)) {
    rememberModel(orgId, "")
    return ""
  }
  return stored
}

function rememberModel(orgId: string, model: string) {
  try {
    if (model) window.localStorage.setItem(`leadstudio:model:${orgId}`, model)
    else window.localStorage.removeItem(`leadstudio:model:${orgId}`)
  } catch {
    // Preferência só de conveniência; sem armazenamento, volta ao padrão.
  }
}

/** Seleção do modelo: recomendados, outros adequados para sites (gratuitos e pagos) ou id digitado. */
function ModelPicker({ choice, value, onChange, error }: { choice: ModelChoice; value: string; onChange: (v: string) => void; error?: string | undefined }) {
  const known = new Map(choice.models.map((m) => [m.id, m]))
  const listed = value === "" || known.has(value)
  const [custom, setCustom] = React.useState(!listed)
  const recommended = choice.recommended.filter((r) => known.has(r.id))
  const recIds = new Set(recommended.map((r) => r.id))
  const free = choice.models.filter((m) => m.free && !recIds.has(m.id))
  const paid = choice.models.filter((m) => !m.free && !recIds.has(m.id))
  const selected = known.get(value)
  const why = recommended.find((r) => r.id === value)?.why
  const label = (m: ModelChoice["models"][number]) =>
    m.free ? `${m.name} — grátis` : `${m.name} — ${usd(m.inputPerMillion)} / ${usd(m.outputPerMillion)} por 1M tokens`

  return (
    <Field
      id="generation-model"
      label="Modelo de IA (OpenRouter)"
      description={
        choice.models.length === 0
          ? "Não foi possível carregar a lista do OpenRouter agora. Digite o id do modelo (ex.: google/gemini-2.5-flash) ou deixe vazio para usar o padrão."
          : why ?? (selected ? `${selected.id}` : `Padrão do worker: ${choice.defaultModel ?? "openrouter/free"}.`)
      }
      error={error}
    >
      {(field) =>
        choice.models.length === 0 || custom ? (
          <div className="grid gap-2">
            <Input {...field} value={value} placeholder={choice.defaultModel ?? "openrouter/free"} maxLength={120} onChange={(e) => onChange(e.target.value.trim())} />
            {choice.models.length > 0 ? (
              <button type="button" className="w-fit text-xs font-medium text-primary-text underline-offset-4 hover:underline" onClick={() => { setCustom(false); onChange("") }}>
                Escolher da lista
              </button>
            ) : null}
          </div>
        ) : (
          <NativeSelect
            {...field}
            value={value}
            onChange={(e) => {
              if (e.target.value === CUSTOM) {
                setCustom(true)
                onChange("")
              } else onChange(e.target.value)
            }}
          >
            <option value="">Padrão do worker ({choice.defaultModel ?? "openrouter/free"})</option>
            {recommended.length > 0 ? (
              <optgroup label="Recomendados para sites">
                {recommended.map((r) => {
                  const m = known.get(r.id)
                  return m ? <option key={m.id} value={m.id}>{label(m)}</option> : null
                })}
              </optgroup>
            ) : null}
            {free.length > 0 ? (
              <optgroup label="Também adequados — gratuitos">
                {free.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </optgroup>
            ) : null}
            {paid.length > 0 ? (
              <optgroup label="Também adequados — pagos (do mais barato)">
                {paid.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </optgroup>
            ) : null}
            <option value={CUSTOM}>Outro (digitar o id)…</option>
          </NativeSelect>
        )
      }
    </Field>
  )
}

/** Acompanha o job em tempo real (Supabase Realtime, sujeito a RLS) com polling de reserva. */
function useLiveJob(initial: JobView | null): JobView | null {
  const [job, setJob] = React.useState(initial)
  const router = useRouter()
  // Novo estado vindo do servidor (router.refresh) substitui o local.
  const [prevInitial, setPrevInitial] = React.useState(initial)
  if (prevInitial !== initial) {
    setPrevInitial(initial)
    setJob(initial)
  }

  const id = job?.id
  const active = job ? isActive(job.status) : false
  React.useEffect(() => {
    if (!id || !active) return
    const supabase = createClient()
    const channel = supabase
      .channel(`generation:${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "generation_jobs", filter: `id=eq.${id}` }, (payload) => {
        const next = toJobView(payload.new as JobRowLike)
        setJob(next)
        if (!isActive(next.status)) router.refresh()
      })
      .subscribe()
    const poll = window.setInterval(() => router.refresh(), 15_000)
    return () => {
      window.clearInterval(poll)
      void supabase.removeChannel(channel)
    }
  }, [id, active, router])
  return job
}

function StepList({ job }: { job: JobView }) {
  const running = job.status === "running"
  const current = GENERATION_STEPS.find((s) => !job.completedSteps.includes(s))
  return (
    <ol className="grid gap-1.5 text-sm" aria-label="Etapas da geração">
      {GENERATION_STEPS.map((step) => {
        const done = job.completedSteps.includes(step)
        const now = running && step === current
        return (
          <li key={step} className={cn("flex items-center gap-2", !done && !now && "text-muted-foreground")}>
            {done ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : now ? (
              <Spinner aria-hidden className="size-4 text-primary-text" />
            ) : (
              <Circle aria-hidden className="size-4 opacity-40" />
            )}
            <span>{STEP_LABELS[step]}</span>
            <span className="sr-only">{done ? "(concluída)" : now ? "(em andamento)" : "(pendente)"}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** Site por modelo pronto: sem IA, criado na hora. */
function StarterButton({ orgId, slug, leadId, primary }: { orgId: string; slug: string; leadId: string; primary: boolean }) {
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const create = () =>
    startTransition(async () => {
      const result = await createStarterSiteAction({ orgId, leadId, idempotencyKey: crypto.randomUUID() })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.message ?? "Site criado.")
      router.push(`/o/${slug}/prototypes/${result.data.prototypeId}`)
    })
  return (
    <Button variant={primary ? "primary" : "secondary"} disabled={pending} onClick={create}>
      {pending ? <Spinner aria-hidden /> : <LayoutTemplate aria-hidden />} Criar site com modelo pronto
    </Button>
  )
}

function RequestDialog({
  orgId,
  slug,
  activeGuidelines,
  leadId,
  disabled,
  label,
  modelChoice,
}: {
  orgId: string
  slug: string
  activeGuidelines: number
  leadId: string
  disabled: boolean
  label: string
  modelChoice?: ModelChoice | null | undefined
}) {
  const [open, setOpen] = React.useState(false)
  const [instructions, setInstructions] = React.useState("")
  const [model, setModel] = React.useState("")
  const [modelError, setModelError] = React.useState<string | undefined>()
  const [error, setError] = React.useState<string | undefined>()
  const [key, setKey] = React.useState("")
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setKey(crypto.randomUUID())
      setError(undefined)
      setModelError(undefined)
      if (modelChoice) setModel(storedModel(orgId, modelChoice))
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const chosen = modelChoice ? model.trim() : ""
    if (chosen && !MODEL_ID.test(chosen)) {
      setModelError("Use o id do modelo como aparece no OpenRouter, ex.: google/gemini-2.5-flash.")
      return
    }
    startTransition(async () => {
      const result = await requestGenerationAction({ orgId, leadId, instructions: instructions.trim() || undefined, model: chosen || undefined, idempotencyKey: key })
      if (!result.ok) {
        if (result.fieldErrors?.model) setModelError(result.fieldErrors.model)
        else setError(result.fieldErrors?.instructions ?? result.error)
        return
      }
      if (modelChoice) rememberModel(orgId, chosen)
      toast.success(result.message ?? "Geração iniciada.")
      setOpen(false)
      setInstructions("")
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button disabled={disabled}>
          <Sparkles aria-hidden /> {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Gerar protótipo de site</DialogTitle>
            <DialogDescription>
              A IA analisa os dados do lead e monta um site com textos e identidade visual. Fatos como contato e avaliação vêm só dos dados reais do
              lead. Fotos e vídeos vêm de banco licenciado quando configurado.
            </DialogDescription>
          </DialogHeader>
          <Field id="generation-instructions" label="Orientações (opcional)" description="Ex.: destacar encomendas para eventos; tom mais sofisticado." error={error}>
            {(field) => (
              <Textarea {...field} maxLength={1000} rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            )}
          </Field>
          {modelChoice ? <ModelPicker choice={modelChoice} value={model} onChange={(v) => { setModel(v); setModelError(undefined) }} error={modelError} /> : null}
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <BookOpenText aria-hidden className="mt-px size-3.5 shrink-0" />
            <span>
              {activeGuidelines === 0
                ? "Nenhuma diretriz de IA ativa. "
                : `${activeGuidelines} ${activeGuidelines === 1 ? "diretriz ativa será considerada" : "diretrizes ativas serão consideradas"} (as que valem para o segmento do lead). `}
              <Link href={`/o/${slug}/settings/guidelines`} className="font-medium text-primary-text underline-offset-4 hover:underline">
                Ver diretrizes
              </Link>
            </span>
          </p>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner aria-hidden /> : <Sparkles aria-hidden />} Gerar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Nova tentativa com outro modelo: reaproveita as etapas já concluídas do job. */
function RetryModelDialog({ orgId, jobId, current, modelChoice, disabled }: { orgId: string; jobId: string; current: string | null; modelChoice: ModelChoice; disabled: boolean }) {
  const [open, setOpen] = React.useState(false)
  const [model, setModel] = React.useState("")
  const [modelError, setModelError] = React.useState<string | undefined>()
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const chosen = model.trim()
    if (!chosen) {
      setModelError("Escolha o modelo para a nova tentativa.")
      return
    }
    if (!MODEL_ID.test(chosen)) {
      setModelError("Use o id do modelo como aparece no OpenRouter, ex.: google/gemini-2.5-flash.")
      return
    }
    startTransition(async () => {
      const result = await retryGenerationAction({ orgId, jobId, model: chosen })
      if (!result.ok) {
        if (result.fieldErrors?.model) setModelError(result.fieldErrors.model)
        else toast.error(result.error)
        return
      }
      rememberModel(orgId, chosen)
      toast.success(result.message ?? "Geração retomada.")
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setModelError(undefined)
          const stored = storedModel(orgId, modelChoice)
          setModel(stored && stored !== current ? stored : "")
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" disabled={disabled}>
          <Sparkles aria-hidden /> Tentar com outro modelo
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Tentar com outro modelo</DialogTitle>
            <DialogDescription>
              As etapas já concluídas são reaproveitadas; só as que faltam usam o novo modelo.
              {current ? ` Modelo anterior: ${current}.` : ""} Modelos gratuitos podem falhar nas etapas longas (textos); os recomendados costumam concluir.
            </DialogDescription>
          </DialogHeader>
          <ModelPicker choice={modelChoice} value={model} onChange={(v) => { setModel(v); setModelError(undefined) }} error={modelError} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner aria-hidden /> : <RotateCcw aria-hidden />} Tentar novamente
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function GenerationPanel({ orgId, slug, leadId, job: initialJob, canRequest, generatorAvailable, budget, leadDeleted, activeGuidelines, generatorProblem, modelChoice }: Props) {
  const job = useLiveJob(initialJob)
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const active = job ? isActive(job.status) : false
  const overBudget = budget ? budget.usedMicros >= budget.budgetMicros : false

  const run = (action: () => Promise<{ ok: boolean; error?: string; message?: string | undefined }>) =>
    startTransition(async () => {
      const result = await action()
      if (result.ok) toast.success(result.message ?? "Pronto.")
      else toast.error(result.error ?? "Não foi possível concluir.")
      router.refresh()
    })

  return (
    <div className="grid gap-4">
      {job ? (
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONES[job.status]}>{STATUS_LABELS[job.status]}</Badge>
              {job.engine === "template" ? <Badge tone="neutral">Modelo pronto</Badge> : null}
              {job.engine === "ai" && job.model ? <span className="text-xs text-muted-foreground">Modelo: {job.model}</span> : null}
            </div>
            {job.costMicros > 0 ? <span className="text-xs text-muted-foreground tabular-nums">Custo IA: {formatUsd(job.costMicros)}</span> : null}
          </div>
          {active || job.status === "failed" ? <StepList job={job} /> : null}
          {job.status === "failed" && job.errorMessage ? <Alert tone="danger">{job.errorMessage}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            {job.status === "succeeded" && job.prototypeId ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`/o/${slug}/prototypes/${job.prototypeId}`}>
                  <ExternalLink aria-hidden /> Ver protótipo
                </Link>
              </Button>
            ) : null}
            {active && canRequest ? (
              <Button variant="danger-ghost" size="sm" disabled={pending} onClick={() => run(() => cancelGenerationAction({ orgId, jobId: job.id }))}>
                <X aria-hidden /> Cancelar
              </Button>
            ) : null}
            {(job.status === "failed" || job.status === "canceled") && canRequest ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={pending || !generatorAvailable || overBudget}
                onClick={() => run(() => retryGenerationAction({ orgId, jobId: job.id }))}
              >
                <RotateCcw aria-hidden /> Tentar novamente
              </Button>
            ) : null}
            {(job.status === "failed" || job.status === "canceled") && canRequest && job.engine === "ai" && modelChoice ? (
              <RetryModelDialog orgId={orgId} jobId={job.id} current={job.model} modelChoice={modelChoice} disabled={pending || !generatorAvailable || overBudget} />
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum site gerado para este lead ainda.</p>
      )}

      {canRequest && !active && !leadDeleted ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {generatorAvailable && !overBudget ? (
              <>
                <RequestDialog orgId={orgId} slug={slug} activeGuidelines={activeGuidelines} leadId={leadId} disabled={false} modelChoice={modelChoice} label={job?.status === "succeeded" ? "Gerar novamente com IA" : "Gerar site com IA"} />
                <StarterButton orgId={orgId} slug={slug} leadId={leadId} primary={false} />
              </>
            ) : (
              <StarterButton orgId={orgId} slug={slug} leadId={leadId} primary />
            )}
          </div>
          {!generatorAvailable && generatorProblem ? (
            <Alert tone="warning" title="Geração com IA indisponível.">
              {generatorProblem}
            </Alert>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {!generatorAvailable
              ? "O modelo pronto usa os dados do lead e um layout do segmento, sem IA e sem custo. A geração com IA aparece quando o worker estiver configurado."
              : overBudget
                ? "O orçamento mensal de IA da organização foi atingido; o modelo pronto continua disponível."
                : "O modelo pronto é instantâneo e sem custo; a IA escreve textos e identidade sob medida."}
          </p>
        </div>
      ) : null}
      {budget ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          Orçamento de IA do mês: {formatUsd(budget.usedMicros)} de {formatUsd(budget.budgetMicros)}
        </p>
      ) : null}
    </div>
  )
}
