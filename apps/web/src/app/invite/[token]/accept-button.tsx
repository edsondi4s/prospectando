"use client"

import { Button } from "@leadstudio/ui/button"
import { toast } from "@leadstudio/ui/toaster"
import * as React from "react"
import { acceptInvitationAction } from "@/server/organization-actions"

export function AcceptInvitationButton({ token }: { token: string }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Button
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await acceptInvitationAction({ token })
          if (result && !result.ok) toast.error(result.error)
        })
      }
    >
      Aceitar convite
    </Button>
  )
}
