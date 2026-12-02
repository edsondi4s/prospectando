"use client"

import { ORG_ROLES, ROLE_LABELS, type OrgRole } from "@leadstudio/security"
import { Button } from "@leadstudio/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@leadstudio/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@leadstudio/ui/dropdown-menu"
import { toast } from "@leadstudio/ui/toaster"
import { MoreHorizontal, UserMinus } from "lucide-react"
import * as React from "react"
import { changeMemberRoleAction, removeMemberAction, revokeInvitationAction } from "@/server/organization-actions"

export function MemberActions(props: { orgId: string; userId: string; name: string; role: OrgRole; isLastAdmin: boolean }) {
  const [confirmRemove, setConfirmRemove] = React.useState(false)
  const [pending, startTransition] = React.useTransition()

  const changeRole = (role: string) =>
    startTransition(async () => {
      const result = await changeMemberRoleAction({ orgId: props.orgId, userId: props.userId, role })
      if (result.ok) toast.success(result.message)
      else toast.error(result.error)
    })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Ações para ${props.name}`} loading={pending}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Papel</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={props.role} onValueChange={changeRole}>
            {ORG_ROLES.map((r) => (
              <DropdownMenuRadioItem key={r} value={r} disabled={props.isLastAdmin && r !== "admin"}>
                {ROLE_LABELS[r]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" disabled={props.isLastAdmin} onSelect={() => setConfirmRemove(true)}>
            <UserMinus aria-hidden /> Remover da organização
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover {props.name}?</DialogTitle>
            <DialogDescription>O acesso à organização será revogado imediatamente.</DialogDescription>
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
                  const result = await removeMemberAction({ orgId: props.orgId, userId: props.userId })
                  if (result.ok) {
                    toast.success(result.message)
                    setConfirmRemove(false)
                  } else toast.error(result.error)
                })
              }
            >
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function RevokeInvitationButton({ orgId, invitationId }: { orgId: string; invitationId: string }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Button
      variant="danger-ghost"
      size="sm"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokeInvitationAction({ orgId, invitationId })
          if (result.ok) toast.success(result.message)
          else toast.error(result.error)
        })
      }
    >
      Revogar
    </Button>
  )
}
