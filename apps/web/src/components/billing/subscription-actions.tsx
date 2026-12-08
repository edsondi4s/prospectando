"use client"

import { Button } from "@leadstudio/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@leadstudio/ui/dropdown-menu"
import { toast } from "@leadstudio/ui/toaster"
import { MoreHorizontal } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { manageSubscriptionAction } from "@/server/billing-actions"

/** Ações de uma assinatura (Stripe): atualizar, agendar/desfazer cancelamento, cancelar já. */
export function SubscriptionActions({
  orgId,
  subscriptionId,
  canManage,
  cancelScheduled,
  ended,
  invoiceUrl,
}: {
  orgId: string
  subscriptionId: string
  canManage: boolean
  cancelScheduled: boolean
  ended: boolean
  invoiceUrl: string | null
}) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const run = (op: "period_end" | "now" | "resume" | "sync") =>
    startTransition(async () => {
      const r = await manageSubscriptionAction({ orgId, subscriptionId, op })
      if (r.ok) {
        toast.success(r.message ?? "Feito.")
        router.refresh()
      } else toast.error(r.error)
    })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Ações da assinatura" loading={pending}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => run("sync")}>Atualizar do Stripe</DropdownMenuItem>
        {invoiceUrl ? (
          <DropdownMenuItem asChild>
            <a href={invoiceUrl} target="_blank" rel="noreferrer">
              Link para pagar a fatura em aberto
            </a>
          </DropdownMenuItem>
        ) : null}
        {canManage && !ended ? (
          <>
            <DropdownMenuSeparator />
            {cancelScheduled ? (
              <DropdownMenuItem onSelect={() => run("resume")}>Desfazer cancelamento</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => run("period_end")}>Cancelar no fim do período</DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="text-danger-text"
              onSelect={() => {
                if (window.confirm("Cancelar agora? O site sai do ar e o cliente não é mais cobrado.")) run("now")
              }}
            >
              Cancelar agora
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
