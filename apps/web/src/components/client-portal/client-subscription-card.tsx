"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { useRouter } from "next/navigation"
import * as React from "react"
import { clientSubscriptionAction } from "@/server/client-subscription-actions"

export interface ClientSubscription {
  status: string
  amountCents: number
  interval: string
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  trialEnd?: string | null
  canceledAt: string | null
  planName: string | null
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null)

const STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  active: { label: "Ativa", tone: "success" },
  trialing: { label: "Em teste", tone: "success" },
  past_due: { label: "Pagamento atrasado", tone: "warning" },
  unpaid: { label: "Pagamento pendente", tone: "warning" },
  canceled: { label: "Cancelada", tone: "danger" },
  incomplete_expired: { label: "Encerrada", tone: "danger" },
}

/** Assinatura do site no painel do cliente: situação, próxima cobrança e cancelamento. */
export function ClientSubscriptionCard({ prototypeId, agencyName, subscription }: { prototypeId: string; agencyName: string; subscription: ClientSubscription | null }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [pending, startTransition] = React.useTransition()

  if (!subscription) {
    return <Alert tone="info">Nenhuma assinatura encontrada para este site. Em caso de dúvida, fale com {agencyName}.</Alert>
  }
  const s = subscription
  const ended = s.status === "canceled" || s.status === "incomplete_expired"
  const status = s.cancelAtPeriodEnd && !ended ? { label: "Cancelamento agendado", tone: "warning" as const } : (STATUS[s.status] ?? { label: s.status, tone: "neutral" as const })
  const periodEnd = date(s.currentPeriodEnd)

  const run = (op: "period_end" | "resume") =>
    startTransition(async () => {
      const r = await clientSubscriptionAction({ prototypeId, op })
      if (r.ok) {
        toast.success(r.message ?? "Feito.")
        setOpen(false)
        router.refresh()
      } else toast.error(r.error)
    })

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{s.planName ?? "Assinatura do site"}</CardTitle>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <CardDescription>
          {money.format(s.amountCents / 100)} {s.interval === "year" ? "por ano" : "por mês"}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          {ended
            ? `A assinatura foi encerrada${date(s.canceledAt) ? ` em ${date(s.canceledAt)}` : ""}. Para voltar a ter o site no ar, fale com ${agencyName}.`
            : s.cancelAtPeriodEnd
              ? `Você pediu o cancelamento. O site continua no ar até ${periodEnd ?? "o fim do período já pago"} e não haverá novas cobranças.`
              : s.status === "trialing" && date(s.trialEnd ?? null)
                ? `Teste grátis até ${date(s.trialEnd ?? null)}. A primeira cobrança acontece nesse dia, no cartão cadastrado. Cancele antes disso para não ser cobrado.`
                : periodEnd
                ? `Próxima cobrança em ${periodEnd}.`
                : "Assinatura em dia."}
        </p>
        {!ended ? (
          <div className="flex flex-wrap gap-2">
            {s.cancelAtPeriodEnd ? (
              <Button onClick={() => run("resume")} loading={pending}>
                Manter minha assinatura
              </Button>
            ) : (
              <Button variant="danger-ghost" onClick={() => setOpen(true)}>
                Cancelar assinatura
              </Button>
            )}
          </div>
        ) : null}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar a assinatura?</DialogTitle>
            <DialogDescription>
              O site continua no ar até {periodEnd ?? "o fim do período já pago"}. Depois disso, ele sai do ar e não haverá novas cobranças. Você pode desfazer até essa data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Voltar</Button>
            </DialogClose>
            <Button variant="danger" onClick={() => run("period_end")} loading={pending}>
              Confirmar cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
