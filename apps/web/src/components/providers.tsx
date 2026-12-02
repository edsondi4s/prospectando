"use client"

import { Toaster } from "@leadstudio/ui/toaster"
import { TooltipProvider } from "@leadstudio/ui/tooltip"
import { ThemeProvider, useTheme } from "next-themes"
import * as React from "react"

function ThemedToaster() {
  const { resolvedTheme } = useTheme()
  return <Toaster theme={resolvedTheme === "light" ? "light" : "dark"} />
}

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string | undefined }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange nonce={nonce}>
      <TooltipProvider delayDuration={300}>
        {children}
        <ThemedToaster />
      </TooltipProvider>
    </ThemeProvider>
  )
}
