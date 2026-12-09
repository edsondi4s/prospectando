"use client"

import { applyStarterTemplate, FONT_CATALOG, STARTER_TEMPLATES, type StarterTemplateId } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { toast } from "@leadstudio/ui/toaster"
import { Check, LayoutTemplate } from "lucide-react"
import { useState } from "react"
import { TemplateThumb } from "@/components/generation/starter-template-thumb"
import type { EditorApi } from "./use-editor"

const APPLICABLE = STARTER_TEMPLATES.filter((t) => t.seed !== null)

/** Troca o modelo visual de um site já criado, mantendo textos e fotos (dá para desfazer). */
export function TemplateSwitcher({ editor }: { editor: EditorApi }) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<StarterTemplateId | null>(null)

  const apply = () => {
    if (!choice) return
    const label = APPLICABLE.find((t) => t.id === choice)?.label ?? ""
    if (editor.apply((d) => applyStarterTemplate(d, choice))) {
      toast.success(`Modelo ${label} aplicado. Use Desfazer (Ctrl+Z) para voltar.`)
      setOpen(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setChoice(null) }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" title="Aplicar outro modelo visual mantendo textos e fotos">
          <LayoutTemplate /> <span className="sr-only xl:not-sr-only">Trocar modelo</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Trocar o modelo do site</DialogTitle>
          <DialogDescription>
            Muda cores, fontes, menu e o desenho de cada seção. Os textos, as fotos, o logotipo e as páginas continuam os mesmos. Dá para desfazer depois.
          </DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Modelos" className="scroll-thin -mx-6 grid min-h-0 flex-1 gap-3 overflow-y-auto px-6 py-1 sm:grid-cols-2 lg:grid-cols-4">
          {APPLICABLE.map((t) => {
            const selected = choice === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setChoice(t.id)}
                className={cn("grid gap-2 rounded-lg border p-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", selected ? "border-primary bg-primary/5" : "border-border hover:bg-surface-2")}
              >
                <TemplateThumb template={t} />
                <span className="flex items-center justify-between gap-2 px-0.5 text-sm font-semibold">
                  {t.label}
                  {selected ? <Check aria-hidden className="size-4 text-primary-text" /> : null}
                </span>
                <span className="px-0.5 text-xs text-muted-foreground">{t.description}</span>
                {t.seed ? <span className="px-0.5 text-[11px] text-muted-foreground">{FONT_CATALOG[t.seed.heading].label} + {FONT_CATALOG[t.seed.body].label}</span> : null}
              </button>
            )
          })}
        </div>
        <DialogFooter className="-mx-6 -mb-6 border-t border-border px-6 py-4">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button disabled={!choice} onClick={apply}>
            <LayoutTemplate /> Aplicar modelo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
