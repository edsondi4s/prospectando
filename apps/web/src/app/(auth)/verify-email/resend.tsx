"use client"

import { Button } from "@leadstudio/ui/button"
import { toast } from "@leadstudio/ui/toaster"
import * as React from "react"
import { resendConfirmationAction } from "../actions"

export function ResendConfirmation({ email }: { email: string }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await resendConfirmationAction({ email })
          if (result.ok) toast.success(result.message)
          else toast.error(result.error)
        })
      }
    >
      Reenviar link
    </Button>
  )
}
