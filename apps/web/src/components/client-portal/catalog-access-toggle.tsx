"use client"

import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { useRouter } from "next/navigation"
import * as React from "react"
import { setCatalogAgencyAccessAction } from "@/server/client-portal-actions"

/** Chave do cliente: a agência pode (ou não) ver e cadastrar itens do catálogo. */
export function CatalogAccessToggle({ prototypeId, agencyName, allowed }: { prototypeId: string; agencyName: string; allowed: boolean }) {
  const router = useRouter()
  const [value, setValue] = React.useState(allowed)
  const [pending, startTransition] = React.useTransition()
  const change = (next: boolean) => {
    setValue(next)
    startTransition(async () => {
      const r = await setCatalogAgencyAccessAction({ prototypeId, allow: next })
      if (r.ok) {
        toast.success(r.message ?? "Feito.")
        router.refresh()
      } else {
        setValue(!next)
        toast.error(r.error)
      }
    })
  }
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface p-4">
      <div className="grid gap-0.5">
        <label htmlFor="catalog-agency-access" className="text-sm font-medium">
          Permitir que {agencyName} cadastre produtos e serviços
        </label>
        <p className="text-xs text-muted-foreground">
          {value ? "A agência pode ver e alterar o seu catálogo." : "Só você vê e altera o catálogo. A agência não tem acesso."}
        </p>
      </div>
      <Switch id="catalog-agency-access" checked={value} onCheckedChange={change} disabled={pending} />
    </div>
  )
}
