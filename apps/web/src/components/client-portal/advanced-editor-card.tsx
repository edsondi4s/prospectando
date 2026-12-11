"use client"

import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { AlertTriangle, PencilRuler } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { setClientAdvancedEditorAction } from "@/server/client-portal-actions"

/** Editor avançado: o mesmo editor da agência, liberado pelo cliente por conta e risco dele. */
export function AdvancedEditorCard({ prototypeId, agencyName, enabled }: { prototypeId: string; agencyName: string; enabled: boolean }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [accepted, setAccepted] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const editorHref = `/cliente/${prototypeId}/editor`

  const enable = () =>
    startTransition(async () => {
      const r = await setClientAdvancedEditorAction({ prototypeId, enable: true, acceptedRisk: accepted })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      setOpen(false)
      router.push(editorHref)
    })
  const disable = () =>
    startTransition(async () => {
      const r = await setClientAdvancedEditorAction({ prototypeId, enable: false })
      if (r.ok) {
        toast.success(r.message ?? "Feito.")
        router.refresh()
      } else toast.error(r.error)
    })

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
          <PencilRuler aria-hidden className="size-4" />
        </span>
        <div className="grid min-w-0 gap-0.5">
          <p className="text-sm font-medium">Editor avançado</p>
          <p className="text-xs text-muted-foreground">
            {enabled
              ? "Liberado. Você pode mudar seções, cores, fontes e o modelo do site. As alterações são por sua conta e risco."
              : "O mesmo editor usado pela agência: seções, cores, fontes e modelo do site. Indicado para quem tem experiência."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {enabled ? (
          <>
            <Button size="sm" variant="ghost" loading={pending} onClick={disable}>
              Desativar
            </Button>
            <Button size="sm" asChild>
              <Link href={editorHref}>Abrir editor avançado</Link>
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Liberar editor avançado
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setAccepted(false) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle aria-hidden className="size-5 text-warning" /> Liberar o editor avançado
            </DialogTitle>
            <DialogDescription>Leia com atenção antes de continuar.</DialogDescription>
          </DialogHeader>
          <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
            <li>Você poderá alterar a estrutura, as cores, as fontes e o modelo do site, como a agência faz.</li>
            <li>Alterações erradas podem deixar o site desconfigurado, mais lento ou com textos e imagens fora do lugar.</li>
            <li>Ao publicar, o site no ar passa a ser exatamente o que você montou, inclusive substituindo ajustes da agência ainda não publicados.</li>
            <li>Correções de problemas causados por essas alterações podem não estar incluídas no serviço de {agencyName}.</li>
          </ul>
          <label className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            <span>Entendo que as alterações feitas no editor avançado são por minha conta e risco.</span>
          </label>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button disabled={!accepted} loading={pending} onClick={enable}>
              Liberar e abrir o editor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
