"use client"

import type { BillingInterval } from "@leadstudio/db"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { toast } from "@leadstudio/ui/toaster"
import { CheckCircle2, CircleDashed, ExternalLink, Pencil, Plus } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { formatCents, formatPrice, parseMoneyToCents } from "@/lib/billing/format"
import { connectStripeAction, savePlanAction, setGraceDaysAction } from "@/server/billing-actions"

export interface PlanView {
  id: string
  name: string
  description: string
  amountCents: number
  setupFeeCents: number
  interval: BillingInterval
  active: boolean
  trialDays: number
}

export interface AccountView {
  connected: boolean
  chargesEnabled: boolean
  payoutsEnabled: boolean
  detailsSubmitted: boolean
  graceDays: number
}

function Step({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {done ? <CheckCircle2 aria-hidden className="size-4 text-success" /> : <CircleDashed aria-hidden className="size-4 text-muted-foreground" />}
      <span className={done ? undefined : "text-muted-foreground"}>{children}</span>
    </li>
  )
}

/** Conexão com o Stripe (um botão) e prazo de carência. */
export function StripeConnectCard({ orgId, account, canManage, configured, missing = [] }: { orgId: string; account: AccountView; canManage: boolean; configured: boolean; missing?: string[] }) {
  const [pending, startTransition] = React.useTransition()
  const [error, setError] = React.useState<string | null>(null)
  const [grace, setGrace] = React.useState(String(account.graceDays))
  const [savingGrace, startGrace] = React.useTransition()
  const ready = account.chargesEnabled

  const connect = () => {
    setError(null)
    startTransition(async () => {
      const result = await connectStripeAction({ orgId })
      if (result.ok) window.location.assign(result.data.url)
      else setError(result.error)
    })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Conta Stripe</CardTitle>
          {ready ? <Badge tone="success">Recebendo pagamentos</Badge> : account.connected ? <Badge tone="warning">Cadastro pendente</Badge> : <Badge>Não conectada</Badge>}
        </div>
        <CardDescription>
          Os clientes pagam a assinatura do site direto na sua conta Stripe. O cadastro (CPF/CNPJ e conta bancária) é feito na página do próprio Stripe.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!configured ? (
          <Alert tone="warning">Pagamentos ainda não configurados no servidor. Falta ou está inválida neste ambiente: {missing.join(", ") || "STRIPE_SECRET_KEY / SUPABASE_SECRET_KEY"} (veja docs/DEPLOY.md).</Alert>
        ) : null}
        <FormError message={error} />
        <ul className="grid gap-1.5">
          <Step done={account.connected}>Conta conectada</Step>
          <Step done={account.detailsSubmitted}>Dados enviados ao Stripe</Step>
          <Step done={account.chargesEnabled}>Pode receber pagamentos</Step>
          <Step done={account.payoutsEnabled}>Pode receber transferências na conta bancária</Step>
        </ul>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <Button onClick={connect} loading={pending} disabled={!configured} variant={ready ? "secondary" : "primary"}>
              {account.connected ? (ready ? "Revisar cadastro no Stripe" : "Continuar cadastro no Stripe") : "Conectar Stripe"}
            </Button>
          ) : null}
          {account.connected ? (
            <Button asChild variant="ghost">
              <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer">
                Abrir painel do Stripe <ExternalLink aria-hidden />
              </a>
            </Button>
          ) : null}
        </div>
      </CardContent>
      <CardFooter className="flex-wrap items-end gap-3 border-t border-border">
        <Field id="grace" label="Carência após falha de pagamento" description="Dias que o site continua no ar enquanto o Stripe tenta cobrar de novo." className="w-full min-w-0 sm:max-w-xs">
          {(p) => (
            <div className="flex gap-2">
              <NativeSelect {...p} value={grace} onChange={(e) => setGrace(e.target.value)} disabled={!canManage}>
                {[0, 3, 5, 7, 10, 15, 30].map((d) => (
                  <option key={d} value={d}>
                    {d === 0 ? "Sem carência" : `${String(d)} dias`}
                  </option>
                ))}
              </NativeSelect>
              {canManage ? (
                <Button
                  variant="secondary"
                  loading={savingGrace}
                  disabled={Number(grace) === account.graceDays}
                  onClick={() =>
                    startGrace(async () => {
                      const r = await setGraceDaysAction({ orgId, days: Number(grace) })
                      if (r.ok) toast.success(r.message ?? "Salvo.")
                      else toast.error(r.error)
                    })
                  }
                >
                  Salvar
                </Button>
              ) : null}
            </div>
          )}
        </Field>
      </CardFooter>
    </Card>
  )
}

const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",")

function PlanDialog({ orgId, plan, open, onOpenChange }: { orgId: string; plan: PlanView | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const [error, setError] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [form, setForm] = React.useState({
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    amount: plan ? centsToInput(plan.amountCents) : "",
    setup: plan && plan.setupFeeCents > 0 ? centsToInput(plan.setupFeeCents) : "",
    interval: plan?.interval ?? ("month" as BillingInterval),
    active: plan?.active ?? true,
    trial: String(plan?.trialDays ?? 0),
  })
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const amountCents = parseMoneyToCents(form.amount)
    const setupFeeCents = form.setup.trim() ? parseMoneyToCents(form.setup) : 0
    const errs: Record<string, string> = {}
    if (amountCents === null) errs.amountCents = "Valor inválido."
    if (setupFeeCents === null) errs.setupFeeCents = "Valor inválido."
    const trialDays = Number(form.trial)
    setFieldErrors(errs)
    if (Object.keys(errs).length) return
    startTransition(async () => {
      const r = await savePlanAction({
        orgId,
        planId: plan?.id ?? null,
        name: form.name,
        description: form.description,
        amountCents,
        setupFeeCents,
        interval: form.interval,
        active: form.active,
        trialDays,
      })
      if (r.ok) {
        toast.success(r.message ?? "Salvo.")
        onOpenChange(false)
        router.refresh()
      } else {
        setError(r.error)
        setFieldErrors(r.fieldErrors ?? {})
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{plan ? "Editar plano" : "Novo plano"}</DialogTitle>
            <DialogDescription>Valor que o cliente paga para manter o site no ar. Mudanças valem para novas assinaturas.</DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <Field id="plan-name" label="Nome" error={fieldErrors.name}>
            {(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Site Essencial" maxLength={80} required />}
          </Field>
          <Field id="plan-desc" label="Descrição (opcional)" description="Aparece na página de pagamento." error={fieldErrors.description}>
            {(p) => <Input {...p} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Hospedagem, domínio e ajustes mensais" maxLength={300} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="plan-amount" label="Valor (R$)" error={fieldErrors.amountCents}>
              {(p) => <Input {...p} inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="99,90" required />}
            </Field>
            <Field id="plan-interval" label="Cobrança">
              {(p) => (
                <NativeSelect {...p} value={form.interval} onChange={(e) => set("interval", e.target.value as BillingInterval)}>
                  <option value="month">Mensal</option>
                  <option value="year">Anual</option>
                </NativeSelect>
              )}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="plan-setup" label="Taxa de implantação (R$)" description="Opcional. Cobrada uma vez, no primeiro pagamento." error={fieldErrors.setupFeeCents}>
              {(p) => <Input {...p} inputMode="decimal" value={form.setup} onChange={(e) => set("setup", e.target.value)} placeholder="0,00" />}
            </Field>
            <Field id="plan-trial" label="Teste grátis" description="Cartão obrigatório; a cobrança começa no fim do teste." error={fieldErrors.trialDays}>
              {(p) => (
                <NativeSelect {...p} value={form.trial} onChange={(e) => set("trial", e.target.value)}>
                  {[0, 3, 7, 14, 30].map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? "Sem teste" : `${String(d)} dias`}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-md border border-border p-3 text-sm">
            <span>
              <span className="font-medium">Plano ativo</span>
              <span className="block text-xs text-muted-foreground">Planos inativos não aparecem em novas propostas.</span>
            </span>
            <Switch checked={form.active} onCheckedChange={(v) => set("active", v)} aria-label="Plano ativo" />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Salvar plano
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Catálogo de planos da organização. */
export function PlansCard({ orgId, plans, canManage }: { orgId: string; plans: PlanView[]; canManage: boolean }) {
  const [editing, setEditing] = React.useState<PlanView | null>(null)
  const [open, setOpen] = React.useState(false)
  const openWith = (plan: PlanView | null) => {
    setEditing(plan)
    setOpen(true)
  }
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Planos</CardTitle>
          {canManage ? (
            <Button size="sm" onClick={() => openWith(null)}>
              <Plus aria-hidden /> Novo plano
            </Button>
          ) : null}
        </div>
        <CardDescription>Escolha um plano ao enviar a proposta: ele aparece no botão &quot;Quero este site&quot; da prévia.</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {plans.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">Nenhum plano ainda. Crie o primeiro para poder cobrar assinaturas.</p>
        ) : (
          <>
          <ul className="divide-y divide-border border-t border-border md:hidden" aria-label="Planos">
            {plans.map((plan) => (
              <li key={plan.id} className="flex items-start justify-between gap-3 p-4">
                <div className="grid min-w-0 gap-1">
                  <p className="font-medium break-words">{plan.name}</p>
                  {plan.description ? <p className="text-xs break-words text-muted-foreground">{plan.description}</p> : null}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium tabular-nums">{formatPrice(plan.amountCents, plan.interval)}</span>
                    {plan.setupFeeCents ? <span className="text-xs text-muted-foreground tabular-nums">+ {formatCents(plan.setupFeeCents)} de implantação</span> : null}
                    {plan.trialDays > 0 ? <Badge tone="primary">{plan.trialDays} dias grátis</Badge> : null}
                    {plan.active ? <Badge tone="success">Ativo</Badge> : <Badge>Inativo</Badge>}
                  </div>
                </div>
                {canManage ? (
                  <Button size="icon-sm" variant="ghost" aria-label={`Editar ${plan.name}`} onClick={() => openWith(plan)}>
                    <Pencil aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plano</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Implantação</TableHead>
                <TableHead>Situação</TableHead>
                {canManage ? <TableHead className="w-12" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((plan) => (
                <TableRow key={plan.id}>
                  <TableCell>
                    <p className="font-medium">
                      {plan.name}
                      {plan.trialDays > 0 ? <Badge tone="primary" className="ml-2 align-middle">{plan.trialDays} dias grátis</Badge> : null}
                    </p>
                    {plan.description ? <p className="text-xs text-muted-foreground">{plan.description}</p> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatPrice(plan.amountCents, plan.interval)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{plan.setupFeeCents ? formatCents(plan.setupFeeCents) : "—"}</TableCell>
                  <TableCell>{plan.active ? <Badge tone="success">Ativo</Badge> : <Badge>Inativo</Badge>}</TableCell>
                  {canManage ? (
                    <TableCell>
                      <Button size="icon-sm" variant="ghost" aria-label={`Editar ${plan.name}`} onClick={() => openWith(plan)}>
                        <Pencil aria-hidden />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        )}
      </CardContent>
      {open ? <PlanDialog key={editing?.id ?? "new"} orgId={orgId} plan={editing} open={open} onOpenChange={setOpen} /> : null}
    </Card>
  )
}
