"use client"

import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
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
  const [confirm, setConfirm] = React.useState<"period_end" | "now" | null>(null)
  const run = (op: "period_end" | "now" | "resume" | "sync") =>
    startTransition(async () => {
      const r = await manageSubscriptionAction({ orgId, subscriptionId, op })
      if (r.ok) {
        toast.success(r.message ?? "Feito.")
        setConfirm(null)
        router.refresh()
      } else toast.error(r.error)
    })
  return (
    <>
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
              <DropdownMenuItem onSelect={() => setConfirm("period_end")}>Cancelar no fim do período</DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="text-danger-text"
              onSelect={() => setConfirm("now")}
            >
              Cancelar agora
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={confirm !== null} onOpenChange={(o) => !o && !pending && setConfirm(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{confirm === "now" ? "Cancelar a assinatura agora?" : "Cancelar no fim do período?"}</DialogTitle>
          <DialogDescription>
            {confirm === "now"
              ? "A cobrança para imediatamente no Stripe, o site sai do ar e volta a ser um protótipo. Para voltar, o cliente precisa assinar de novo."
              : "O cliente não será mais cobrado. O site continua no ar até o fim do período já pago e depois volta a ser um protótipo. Dá para desfazer até lá."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => setConfirm(null)}>
            Manter assinatura
          </Button>
          <Button variant="danger" loading={pending} onClick={() => confirm && run(confirm)}>
            {confirm === "now" ? "Cancelar agora" : "Cancelar no fim do período"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}
