"use client"

import type { BillingInterval } from "@leadstudio/db"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { ExternalLink, Mail, MessageCircle, Send } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { formatPrice } from "@/lib/billing/format"
import { renderProposal } from "@/lib/billing/proposal"
import { sendProposalAction } from "@/server/proposal-actions"

export interface ProposalContext {
  orgId: string
  orgName: string
  sellerName: string
  leadId: string
  leadName: string
  leadEmail: string | null
  leadPhone: string | null
  doNotContact: boolean
  prototypeId: string
  emailConfigured: boolean
  paymentsReady: boolean
  currentPlanId: string | null
  templates: { id: string; name: string; subject: string; emailBody: string; whatsappBody: string; isDefault: boolean }[]
  plans: { id: string; name: string; amountCents: number; interval: BillingInterval }[]
}

const textareaClass =
  "min-h-48 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"

/** Botão + diálogo para enviar a proposta (e-mail ou WhatsApp) com o link da prévia. */
export function SendProposalButton(ctx: ProposalContext) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const initialTemplate = ctx.templates.find((t) => t.isDefault) ?? ctx.templates[0] ?? null
  const [channel, setChannel] = React.useState<"email" | "whatsapp">(ctx.leadEmail ? "email" : "whatsapp")
  const [templateId, setTemplateId] = React.useState(initialTemplate?.id ?? "")
  const [planId, setPlanId] = React.useState(ctx.currentPlanId ?? ctx.plans[0]?.id ?? "")
  const [recipient, setRecipient] = React.useState("")
  const [subject, setSubject] = React.useState("")
  const [body, setBody] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [whatsappLink, setWhatsappLink] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  // Preenche o texto a partir do modelo, do plano e do canal ({{link}} fica para o servidor).
  const fill = React.useCallback(
    (next: { channel?: "email" | "whatsapp"; templateId?: string; planId?: string }) => {
      const ch = next.channel ?? channel
      const tpl = ctx.templates.find((t) => t.id === (next.templateId ?? templateId))
      const plan = ctx.plans.find((p) => p.id === (next.planId ?? planId))
      const values = {
        cliente: ctx.leadName,
        link: "{{link}}",
        plano: plan?.name ?? "",
        valor: plan ? formatPrice(plan.amountCents, plan.interval) : "",
        vendedor: ctx.sellerName,
        empresa: ctx.orgName,
      }
      setSubject(tpl ? renderProposal(tpl.subject, values) : "")
      setBody(tpl ? renderProposal(ch === "email" ? tpl.emailBody : tpl.whatsappBody, values) : "")
      setRecipient(ch === "email" ? (ctx.leadEmail ?? "") : (ctx.leadPhone ?? ""))
    },
    [channel, templateId, planId, ctx],
  )

  const openDialog = () => {
    setError(null)
    setFieldErrors({})
    setWhatsappLink(null)
    fill({})
    setOpen(true)
  }

  const send = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const r = await sendProposalAction({
        orgId: ctx.orgId,
        leadId: ctx.leadId,
        prototypeId: ctx.prototypeId,
        templateId: templateId || null,
        planId: planId || null,
        channel,
        recipient,
        subject,
        body,
      })
      if (!r.ok) {
        setError(r.error)
        setFieldErrors(r.fieldErrors ?? {})
        return
      }
      toast.success(r.message ?? "Proposta registrada.")
      router.refresh()
      if (r.data.whatsappUrl) setWhatsappLink(r.data.whatsappUrl)
      else setOpen(false)
    })
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={openDialog} disabled={ctx.doNotContact} title={ctx.doNotContact ? "Lead marcado como “não contatar”" : undefined}>
        <Send aria-hidden /> Enviar proposta
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          {whatsappLink ? (
            <div className="grid gap-5">
              <DialogHeader>
                <DialogTitle>Mensagem pronta</DialogTitle>
                <DialogDescription>Abra o WhatsApp e toque em enviar. A proposta já ficou registrada no histórico do lead.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Fechar
                </Button>
                <Button asChild>
                  <a href={whatsappLink} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
                    <MessageCircle aria-hidden /> Abrir WhatsApp <ExternalLink aria-hidden />
                  </a>
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={send} noValidate className="grid gap-5">
              <DialogHeader>
                <DialogTitle>Enviar proposta para {ctx.leadName}</DialogTitle>
                <DialogDescription>Um link novo da prévia (válido por 30 dias) entra no lugar de {"{{link}}"}.</DialogDescription>
              </DialogHeader>
              <FormError message={error} />

              <div role="radiogroup" aria-label="Canal" className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["email", "E-mail", Mail],
                    ["whatsapp", "WhatsApp", MessageCircle],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={channel === value}
                    onClick={() => {
                      setChannel(value)
                      fill({ channel: value })
                    }}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-2",
                      channel === value && "border-primary bg-primary-soft text-primary-text",
                    )}
                  >
                    <Icon aria-hidden className="size-4" /> {label}
                  </button>
                ))}
              </div>
              {channel === "email" && !ctx.emailConfigured ? <Alert tone="warning">O envio de e-mail não está configurado no servidor. Use o WhatsApp.</Alert> : null}
              {!ctx.paymentsReady ? (
                <Alert tone="info">A conta Stripe ainda não recebe pagamentos: a prévia vai sem o botão &quot;Quero este site&quot;.</Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="p-template" label="Modelo">
                  {(p) => (
                    <NativeSelect
                      {...p}
                      value={templateId}
                      onChange={(e) => {
                        setTemplateId(e.target.value)
                        fill({ templateId: e.target.value })
                      }}
                    >
                      {ctx.templates.length === 0 ? <option value="">Nenhum modelo</option> : null}
                      {ctx.templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
                <Field id="p-plan" label="Plano oferecido">
                  {(p) => (
                    <NativeSelect
                      {...p}
                      value={planId}
                      onChange={(e) => {
                        setPlanId(e.target.value)
                        fill({ planId: e.target.value })
                      }}
                    >
                      <option value="">Sem plano</option>
                      {ctx.plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} · {formatPrice(plan.amountCents, plan.interval)}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </div>

              <Field
                id="p-recipient"
                label={channel === "email" ? "E-mail do cliente" : "WhatsApp do cliente"}
                description={channel === "whatsapp" ? "Com DDD. O WhatsApp abre com a mensagem pronta; você envia pelo seu número." : undefined}
                error={fieldErrors.recipient}
              >
                {(p) => (
                  <Input
                    {...p}
                    type={channel === "email" ? "email" : "tel"}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder={channel === "email" ? "cliente@empresa.com.br" : "(85) 99999-0000"}
                  />
                )}
              </Field>
              {channel === "email" ? (
                <Field id="p-subject" label="Assunto" error={fieldErrors.subject}>
                  {(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />}
                </Field>
              ) : null}
              <Field id="p-body" label="Mensagem" error={fieldErrors.body}>
                {(p) => <textarea {...p} className={textareaClass} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10_000} />}
              </Field>

              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" loading={pending} disabled={channel === "email" && !ctx.emailConfigured}>
                  {channel === "email" ? (
                    <>
                      <Mail aria-hidden /> Enviar e-mail
                    </>
                  ) : (
                    <>
                      <MessageCircle aria-hidden /> Preparar WhatsApp
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
