"use client"

import { Button } from "@leadstudio/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { BulkBar, useSelection } from "@/components/bulk-selection"
import type { ActionResult } from "@/lib/action"
import { deleteLeadsPermanentlyAction, trashLeadsAction } from "@/server/lead-actions"

/**
 * Ações em lote dos leads selecionados: mover para a lixeira (reversível) ou
 * excluir definitivamente junto com os sites (exige confirmação).
 */
export function LeadBulkActions({ orgId, sitesByLead }: { orgId: string; sitesByLead: Record<string, number> }) {
  const { selected, clear } = useSelection()
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [confirmed, setConfirmed] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const confirmId = React.useId()
  const count = selected.length
  const sites = selected.reduce((sum, id) => sum + (sitesByLead[id] ?? 0), 0)
  const leadsText = count === 1 ? "1 lead" : `${String(count)} leads`
  const sitesText = sites === 0 ? "" : sites === 1 ? " e 1 site criado para eles" : ` e ${String(sites)} sites criados para eles`

  const run = <T,>(fn: () => Promise<ActionResult<T>>) =>
    startTransition(async () => {
      const result = await fn()
      if (result.ok) {
        if (result.message) toast.success(result.message)
        setOpen(false)
        setConfirmed(false)
        clear()
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })

  return (
    <BulkBar noun={["lead selecionado", "leads selecionados"]}>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (!o) setConfirmed(false)
        }}
      >
        <DialogTrigger asChild>
          <Button variant="danger" size="sm">
            <Trash2 aria-hidden /> Excluir
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir {leadsText}?</DialogTitle>
            <DialogDescription>
              Mova para a lixeira (dá para restaurar depois) ou exclua definitivamente {count === 1 ? "o lead" : "os leads"}, o histórico{sitesText}.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor={confirmId} className="flex items-start gap-3 rounded-md border border-border bg-surface-2/50 p-3 text-sm">
            <input
              id={confirmId}
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--danger)]"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              Entendo que a exclusão definitiva de {leadsText} {sites > 0 ? "também apaga os sites, as versões e os links compartilhados" : "não pode ser desfeita"}.
            </span>
          </label>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancelar</Button>
            </DialogClose>
            <Button variant="secondary" loading={pending} onClick={() => run(() => trashLeadsAction({ orgId, leadIds: selected }))}>
              Mover para a lixeira
            </Button>
            <Button variant="danger" loading={pending} disabled={!confirmed} onClick={() => run(() => deleteLeadsPermanentlyAction({ orgId, leadIds: selected }))}>
              Excluir definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </BulkBar>
  )
}
