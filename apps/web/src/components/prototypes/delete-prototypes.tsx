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
import { deletePrototypesAction } from "@/server/prototype-actions"

/** Confirmação de exclusão de um ou mais protótipos (não dá para desfazer; o lead continua). */
function DeletePrototypesDialog({ orgId, ids, title, trigger, onDone }: {
  orgId: string
  ids: readonly string[]
  title: string
  trigger: React.ReactNode
  onDone: () => void
}) {
  const [open, setOpen] = React.useState(false)
  const [confirmed, setConfirmed] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const confirmId = React.useId()
  const many = ids.length > 1
  const remove = () =>
    startTransition(async () => {
      const result = await deletePrototypesAction({ orgId, prototypeIds: ids })
      if (result.ok) {
        if (result.message) toast.success(result.message)
        setOpen(false)
        setConfirmed(false)
        onDone()
      } else {
        toast.error(result.error)
      }
    })
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setConfirmed(false)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {many ? "Os sites são apagados" : "O site é apagado"} com páginas, versões, links compartilhados, imagens enviadas, pixels e scripts.
            {many ? " Os leads continuam" : " O lead continua"} e pode{many ? "m" : ""} receber um novo site.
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
          <span>Entendo que a exclusão não pode ser desfeita e que os links já enviados deixam de funcionar.</span>
        </label>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">Cancelar</Button>
          </DialogClose>
          <Button variant="danger" loading={pending} disabled={!confirmed} onClick={remove}>
            Excluir definitivamente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Barra de ações dos protótipos selecionados na lista. */
export function PrototypeBulkActions({ orgId }: { orgId: string }) {
  const { selected, clear } = useSelection()
  const router = useRouter()
  const count = selected.length
  return (
    <BulkBar noun={["protótipo selecionado", "protótipos selecionados"]}>
      <DeletePrototypesDialog
        orgId={orgId}
        ids={selected}
        title={count === 1 ? "Excluir 1 protótipo?" : `Excluir ${String(count)} protótipos?`}
        trigger={
          <Button variant="danger" size="sm">
            <Trash2 aria-hidden /> Excluir
          </Button>
        }
        onDone={() => {
          clear()
          router.refresh()
        }}
      />
    </BulkBar>
  )
}

/** Botão "Excluir" na página do protótipo: volta para a lista depois. */
export function DeletePrototypeButton({ orgId, prototypeId, name, slug }: { orgId: string; prototypeId: string; name: string; slug: string }) {
  const router = useRouter()
  return (
    <DeletePrototypesDialog
      orgId={orgId}
      ids={[prototypeId]}
      title={`Excluir “${name}”?`}
      trigger={
        <Button variant="danger-ghost" size="sm">
          <Trash2 aria-hidden /> Excluir
        </Button>
      }
      onDone={() => router.push(`/o/${slug}/prototypes`)}
    />
  )
}
