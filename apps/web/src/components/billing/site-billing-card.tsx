"use client"

import type { BillingInterval, SubscriptionStatus } from "@leadstudio/db"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { formatPrice, SUBSCRIPTION_LABELS, SUBSCRIPTION_TONES } from "@/lib/billing/format"
import { setPrototypeBillingAction } from "@/server/billing-actions"

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" })

/** Plano oferecido, "exige assinatura" e situação da assinatura do site. */
export function SiteBillingCard(props: {
  orgId: string
  prototypeId: string
  canManage: boolean
  billingHref: string
  subscriptionsHref: string
  paymentsReady: boolean
  planId: string | null
  required: boolean
  plans: { id: string; name: string; amountCents: number; interval: BillingInterval }[]
  subscription: { status: SubscriptionStatus; live: boolean; amountCents: number; interval: BillingInterval; periodEnd: string | null; graceUntil: string | null } | null
}) {
  const router = useRouter()
  const [planId, setPlanId] = React.useState(props.planId ?? "")
  const [required, setRequired] = React.useState(props.required)
  const [pending, startTransition] = React.useTransition()
  const dirty = planId !== (props.planId ?? "") || required !== props.required
  const sub = props.subscription

  const save = () =>
    startTransition(async () => {
      const r = await setPrototypeBillingAction({ orgId: props.orgId, prototypeId: props.prototypeId, planId: planId || null, required })
      if (r.ok) {
        toast.success(r.message ?? "Salvo.")
        router.refresh()
      } else toast.error(r.error)
    })

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Assinatura do site</CardTitle>
          {sub ? <Badge tone={SUBSCRIPTION_TONES[sub.status]}>{SUBSCRIPTION_LABELS[sub.status]}</Badge> : <Badge>Sem assinatura</Badge>}
        </div>
        <CardDescription>
          {sub
            ? `${formatPrice(sub.amountCents, sub.interval)}${sub.periodEnd && sub.status === "active" ? ` · renova em ${date.format(new Date(sub.periodEnd))}` : ""}${
                sub.graceUntil && !["active", "trialing"].includes(sub.status) && sub.live ? ` · no ar até ${date.format(new Date(sub.graceUntil))}` : ""
              }`
            : "O cliente assina pelo botão “Quero este site” da prévia."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-5 text-sm">
        {!props.paymentsReady ? (
          <p className="text-muted-foreground">
            Conecte o Stripe em{" "}
            <Link href={props.billingHref} className="text-primary-text underline underline-offset-2">
              Pagamentos
            </Link>{" "}
            para receber assinaturas.
          </p>
        ) : null}
        <Field id="site-plan" label="Plano oferecido na prévia">
          {(p) => (
            <NativeSelect {...p} value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={!props.canManage}>
              <option value="">Nenhum (sem botão de assinar)</option>
              {props.plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} · {formatPrice(plan.amountCents, plan.interval)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="font-medium">Exige assinatura</span>
            <span className="block text-xs text-muted-foreground">Sem pagamento em dia, o site publicado sai do ar sozinho. Liga automaticamente quando o cliente assina.</span>
          </span>
          <Switch checked={required} onCheckedChange={setRequired} disabled={!props.canManage} aria-label="Exige assinatura" />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {sub ? (
            <Link href={props.subscriptionsHref} className="text-xs text-primary-text hover:underline">
              Ver assinaturas
            </Link>
          ) : (
            <span />
          )}
          {props.canManage ? (
            <Button size="sm" onClick={save} loading={pending} disabled={!dirty}>
              Salvar
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
