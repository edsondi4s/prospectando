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
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import * as React from "react"
import { deleteOrganizationAction, removeMemberAction } from "@/server/organization-actions"

function Row({ title, description, action }: { title: string; description: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="grid gap-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}

export function LeaveOrganization({ orgId, userId }: { orgId: string; userId: string }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Row
      title="Sair da organização"
      description="Você perderá o acesso até ser convidado novamente."
      action={
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Sair</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Sair da organização?</DialogTitle>
              <DialogDescription>Se você for o último administrador, promova outro membro antes.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancelar</Button>
              </DialogClose>
              <Button
                variant="danger"
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await removeMemberAction({ orgId, userId })
                    if (result && !result.ok) toast.error(result.error)
                  })
                }
              >
                Sair da organização
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      }
    />
  )
}

export function DeleteOrganization({ orgId, slug }: { orgId: string; slug: string }) {
  const [confirm, setConfirm] = React.useState("")
  const [error, setError] = React.useState<string | undefined>()
  const [pending, startTransition] = React.useTransition()
  return (
    <Row
      title="Excluir organização"
      description="Remove permanentemente a organização, membros, convites e todos os dados associados."
      action={
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="danger">Excluir</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Excluir organização?</DialogTitle>
              <DialogDescription>
                Esta ação não pode ser desfeita. Digite <strong className="font-mono text-foreground">{slug}</strong> para confirmar.
              </DialogDescription>
            </DialogHeader>
            <Field id="confirmSlug" label="Identificador" error={error}>
              {(p) => (
                <Input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="font-mono" />
              )}
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancelar</Button>
              </DialogClose>
              <Button
                variant="danger"
                disabled={confirm !== slug}
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await deleteOrganizationAction({ orgId, confirmSlug: confirm })
                    if (result && !result.ok) setError(result.error)
                  })
                }
              >
                Excluir permanentemente
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      }
    />
  )
}
