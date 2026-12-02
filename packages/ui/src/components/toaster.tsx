"use client"

import { Toaster as Sonner, toast } from "sonner"

export { toast }

export function Toaster({ theme }: { theme?: "light" | "dark" | "system" | undefined }) {
  return (
    <Sonner
      theme={theme ?? "system"}
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast: "!rounded-lg !border !border-border !bg-surface !text-foreground !shadow-lg !text-[13px]",
          description: "!text-muted-foreground",
        },
      }}
    />
  )
}
