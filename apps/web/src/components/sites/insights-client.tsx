"use client"

import { Button } from "@leadstudio/ui/button"
import { Printer } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"

/** Atualiza os números (visitantes agora) a cada 30 s enquanto a aba está visível. */
export function LiveRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter()
  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh()
    }, seconds * 1000)
    return () => window.clearInterval(id)
  }, [router, seconds])
  return null
}

export function PrintButton() {
  return (
    <Button type="button" size="sm" variant="secondary" onClick={() => window.print()} className="print:hidden">
      <Printer aria-hidden /> Imprimir relatório
    </Button>
  )
}
