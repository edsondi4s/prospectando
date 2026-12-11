"use client"

import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { cn } from "@leadstudio/ui/cn"
import { AlertTriangle, ArrowRight, MousePointerClick, PencilRuler } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { setClientAdvancedEditorAction } from "@/server/client-portal-actions"

const CARD =
  "group grid h-full content-start gap-3 rounded-2xl border border-border bg-surface p-5 text-left transition-colors hover:border-primary/60 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"

/** Personalizar: escolha entre o editor simples (textos e fotos) e o avançado (o mesmo da agência). */
export function EditorChooser({
  prototypeId,
  agencyName,
  advancedEnabled,
  published,
}: {
  prototypeId: string
  agencyName: string
  advancedEnabled: boolean
  published: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [accepted, setAccepted] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const editorHref = `/cliente/${prototypeId}/editor`

  const openAdvanced = () =>
    startTransition(async () => {
      if (!advancedEnabled) {
        const r = await setClientAdvancedEditorAction({ prototypeId, enable: true, acceptedRisk: accepted })
        if (!r.ok) {
          toast.error(r.error)
          return
        }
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

  const canContinue = advancedEnabled || accepted

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        {published ? (
          <Link href={`/cliente/${prototypeId}?aba=site&modo=simples`} className={CARD}>
            <Icon><MousePointerClick aria-hidden className="size-5" /></Icon>
            <div className="grid gap-1">
              <h2 className="text-base font-semibold">Editor simples</h2>
              <p className="text-sm text-muted-foreground">Clique nos textos e nas fotos do site para trocar. Ideal para atualizações do dia a dia, sem risco de mexer no visual.</p>
            </div>
            <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary-text">
              Abrir editor simples <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ) : (
          <div className={cn(CARD, "cursor-not-allowed opacity-70 hover:border-border hover:bg-surface")} aria-disabled>
            <Icon><MousePointerClick aria-hidden className="size-5" /></Icon>
            <div className="grid gap-1">
              <h2 className="text-base font-semibold">Editor simples</h2>
              <p className="text-sm text-muted-foreground">Disponível quando o site estiver no ar. Ele é publicado automaticamente assim que o pagamento da assinatura é confirmado.</p>
            </div>
          </div>
        )}

        <button type="button" className={CARD} onClick={() => setOpen(true)}>
          <Icon tone="warning"><PencilRuler aria-hidden className="size-5" /></Icon>
          <div className="grid gap-1">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
              Editor avançado
              {advancedEnabled ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">Liberado</span> : null}
            </h2>
            <p className="text-sm text-muted-foreground">O mesmo editor usado pela agência: seções, cores, fontes e modelo do site. Indicado para quem tem experiência.</p>
          </div>
          <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary-text">
            Abrir editor avançado <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>
      </div>

      {advancedEnabled ? (
        <p className="text-xs text-muted-foreground">
          Não quer mais usar o editor avançado?{" "}
          <button type="button" className="underline underline-offset-2 hover:text-foreground disabled:opacity-60" disabled={pending} onClick={disable}>
            Desativar
          </button>
        </p>
      ) : null}

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setAccepted(false) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle aria-hidden className="size-5 text-warning" /> Atenção: alterações por sua conta e risco
            </DialogTitle>
            <DialogDescription>O editor avançado dá acesso completo ao visual do site. Leia antes de continuar.</DialogDescription>
          </DialogHeader>
          <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
            <li>Você poderá alterar a estrutura, as cores, as fontes e o modelo do site, como a agência faz.</li>
            <li>Alterações erradas podem deixar o site desconfigurado, mais lento ou com textos e imagens fora do lugar.</li>
            <li>Ao publicar, o site no ar passa a ser exatamente o que você montou, inclusive substituindo ajustes da agência ainda não publicados.</li>
            <li>Correções de problemas causados por essas alterações podem não estar incluídas no serviço de {agencyName}.</li>
          </ul>
          {advancedEnabled ? (
            <p className="rounded-lg border border-border bg-surface-2 p-3 text-sm">Você já aceitou esses riscos. Continue só se souber o que está fazendo.</p>
          ) : (
            <label className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 p-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>Entendo que as alterações feitas no editor avançado são por minha conta e risco.</span>
            </label>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button disabled={!canContinue} loading={pending} onClick={openAdvanced}>
              Continuar para o editor avançado
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Icon({ children, tone }: { children: React.ReactNode; tone?: "warning" }) {
  return (
    <span className={cn("grid size-10 place-items-center rounded-xl", tone === "warning" ? "bg-warning-soft text-warning" : "bg-primary-soft text-primary-text")}>
      {children}
    </span>
  )
}
