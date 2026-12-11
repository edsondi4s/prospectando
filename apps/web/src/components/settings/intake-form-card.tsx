"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Copy, ExternalLink, MessageCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { saveIntakeFormAction } from "@/server/intake-settings-actions"

interface PlanOption {
  id: string
  name: string
  amountCents: number
  interval: string
  trialDays: number
}

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100)

export function IntakeFormCard({
  orgId,
  canManage,
  url,
  chargesEnabled,
  initial,
  plans,
}: {
  orgId: string
  canManage: boolean
  url: string
  chargesEnabled: boolean
  initial: { enabled: boolean; planId: string | null; headline: string; intro: string }
  plans: PlanOption[]
}) {
  const [enabled, setEnabled] = React.useState(initial.enabled)
  const [planId, setPlanId] = React.useState(initial.planId ?? plans[0]?.id ?? "")
  const [headline, setHeadline] = React.useState(initial.headline)
  const [intro, setIntro] = React.useState(initial.intro)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()
  const plan = plans.find((p) => p.id === planId)

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const r = await saveIntakeFormAction({ orgId, enabled, planId: planId || null, headline, intro })
      if (r.ok) {
        setErrors({})
        toast.success(r.message ?? "Salvo.")
        router.refresh()
      } else {
        setErrors(r.fieldErrors ?? {})
        toast.error(r.error)
      }
    })
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success("Link copiado.")
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.")
    }
  }
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Crie o site do seu negócio em poucos minutos: ${url}`)}`

  return (
    <div className="grid gap-6">
      {initial.enabled ? (
        <Card>
          <CardHeader>
            <CardTitle>Link do formulário</CardTitle>
            <CardDescription>Envie para clientes por WhatsApp, e-mail ou coloque na sua bio.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Input readOnly value={url} aria-label="Link do formulário" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={copy}>
                <Copy aria-hidden /> Copiar link
              </Button>
              <Button asChild variant="secondary">
                <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                  <MessageCircle aria-hidden /> Enviar no WhatsApp
                </a>
              </Button>
              <Button asChild variant="ghost">
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden /> Abrir
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Configuração</CardTitle>
          <CardDescription>O cliente vê o site pronto na hora e pode começar o teste grátis do plano escolhido.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="grid gap-5">
            {plans.length === 0 ? (
              <Alert tone="info">Cadastre um plano em Configurações → Pagamentos para oferecer no formulário.</Alert>
            ) : !chargesEnabled ? (
              <Alert tone="warning">Sua conta Stripe ainda não recebe pagamentos. O formulário funciona, mas o botão de teste grátis só aparece depois que o Stripe for liberado.</Alert>
            ) : null}

            <label className="flex items-center justify-between gap-4 rounded-lg border p-4">
              <span className="grid gap-0.5">
                <span className="text-sm font-medium">Formulário ativo</span>
                <span className="text-xs text-muted-foreground">Desligado, o link mostra “formulário indisponível”.</span>
              </span>
              <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canManage} aria-label="Formulário ativo" />
            </label>

            <Field id="intake-plan" label="Plano oferecido" error={errors.planId} description={plan ? `${plan.trialDays > 0 ? `${String(plan.trialDays)} dias grátis, depois ` : ""}${money(plan.amountCents)} ${plan.interval === "year" ? "por ano" : "por mês"}` : undefined}>
              {(p) => (
                <NativeSelect {...p} value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={!canManage || plans.length === 0}>
                  {plans.length === 0 ? <option value="">Nenhum plano ativo</option> : null}
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} · {money(pl.amountCents)}
                      {pl.trialDays > 0 ? ` · ${String(pl.trialDays)} dias grátis` : ""}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            {plan && plan.trialDays === 0 ? (
              <p className="-mt-3 text-xs text-muted-foreground">Este plano não tem teste grátis. Para oferecer, edite o plano em Pagamentos e escolha os dias de teste.</p>
            ) : null}

            <Field id="intake-headline" label="Título da primeira tela (opcional)" error={errors.headline} description="Padrão: “Crie o site do seu negócio em poucos minutos”.">
              {(p) => <Input {...p} maxLength={120} value={headline} onChange={(e) => setHeadline(e.target.value)} disabled={!canManage} />}
            </Field>
            <Field id="intake-intro" label="Texto de boas-vindas (opcional)" error={errors.intro}>
              {(p) => <Textarea {...p} rows={3} maxLength={400} value={intro} onChange={(e) => setIntro(e.target.value)} disabled={!canManage} />}
            </Field>

            {canManage ? (
              <Button type="submit" loading={pending} className="justify-self-start">
                Salvar
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
