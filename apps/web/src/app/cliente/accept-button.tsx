"use client"

import { Button } from "@leadstudio/ui/button"
import { toast } from "@leadstudio/ui/toaster"
import { useTransition } from "react"
import { acceptSiteClientAction } from "@/server/client-portal-actions"

export function AcceptSiteButton({ clientId }: { clientId: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await acceptSiteClientAction({ clientId })
          if (res && !res.ok) toast.error(res.error)
        })
      }
    >
      Aceitar acesso
    </Button>
  )
}
