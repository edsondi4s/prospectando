"use client"

import { GENERATION_STEPS, STEP_LABELS } from "@leadstudio/ai/steps"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Textarea } from "@leadstudio/ui/input"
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
}: {
  orgId: string
  slug: string
  activeGuidelines: number
  leadId: string
  disabled: boolean
  label: string
}) {
  const [open, setOpen] = React.useState(false)
  const [instructions, setInstructions] = React.useState("")
  const [error, setError] = React.useState<string | undefined>()
  const [key, setKey] = React.useState("")
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setKey(crypto.randomUUID())
      setError(undefined)
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await requestGenerationAction({ orgId, leadId, instructions: instructions.trim() || undefined, idempotencyKey: key })
      if (!result.ok) {
        setError(result.fieldErrors?.instructions ?? result.error)
        return
      }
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
              lead; imagens entram como espaços reservados.
            </DialogDescription>
          </DialogHeader>
          <Field id="generation-instructions" label="Orientações (opcional)" description="Ex.: destacar encomendas para eventos; tom mais sofisticado." error={error}>
            {(field) => (
              <Textarea {...field} maxLength={1000} rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            )}
          </Field>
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

export function GenerationPanel({ orgId, slug, leadId, job: initialJob, canRequest, generatorAvailable, budget, leadDeleted, activeGuidelines }: Props) {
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
                <RequestDialog orgId={orgId} slug={slug} activeGuidelines={activeGuidelines} leadId={leadId} disabled={false} label={job?.status === "succeeded" ? "Gerar novamente com IA" : "Gerar site com IA"} />
                <StarterButton orgId={orgId} slug={slug} leadId={leadId} primary={false} />
              </>
            ) : (
              <StarterButton orgId={orgId} slug={slug} leadId={leadId} primary />
            )}
          </div>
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
