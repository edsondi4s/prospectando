"use client"

import { FONT_CATALOG, STARTER_TEMPLATES, type StarterTemplate, type StarterTemplateId } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { Spinner } from "@leadstudio/ui/spinner"
import { toast } from "@leadstudio/ui/toaster"
import { Check, LayoutTemplate, Sparkles } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { createStarterSiteAction } from "@/server/generation-actions"
import type { ReferenceResult } from "@/server/reference-actions"
import { ReferencePicker } from "./reference-picker"
import { TemplateThumb } from "./starter-template-thumb"

function TemplateCard({ template, selected, onSelect }: { template: StarterTemplate; selected: boolean; onSelect: () => void }) {
  const seed = template.seed
  return (
    <label
      className={cn(
        "group relative grid cursor-pointer gap-2 rounded-lg border p-2 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
        selected ? "border-primary bg-primary/5" : "hover:bg-muted/50",
      )}
    >
      <input type="radio" name="starter-template" value={template.id} checked={selected} onChange={onSelect} className="sr-only" />
      <TemplateThumb template={template} />
      <div className="grid gap-1 px-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">{template.label}</span>
          {selected ? <Check aria-hidden className="size-4 text-primary-text" /> : null}
        </div>
        <p className="text-xs text-muted-foreground">{template.description}</p>
        <p className="text-[11px] text-muted-foreground">
          {seed ? `${FONT_CATALOG[seed.heading].label} + ${FONT_CATALOG[seed.body].label}` : "Fontes e cores do segmento"}
          {template.plan ? " · 8 seções" : " · 5 seções"}
        </p>
      </div>
    </label>
  )
}

/** Galeria de modelos antes de criar o site pronto (sem IA, criado na hora). */
export function StarterTemplatePicker({
  orgId,
  slug,
  leadId,
  primary,
  recommended,
}: {
  orgId: string
  slug: string
  leadId: string
  primary: boolean
  recommended?: { segment: string; ids: StarterTemplateId[] } | undefined
}) {
  const recIds = recommended?.ids ?? []
  const recTemplates = recIds.map((id) => STARTER_TEMPLATES.find((t) => t.id === id)).filter((t): t is (typeof STARTER_TEMPLATES)[number] => Boolean(t))
  const others = STARTER_TEMPLATES.filter((t) => !recIds.includes(t.id))
  const [open, setOpen] = React.useState(false)
  const [templateId, setTemplateId] = React.useState<StarterTemplateId>(recIds[0] ?? "editorial")
  const [reference, setReference] = React.useState<ReferenceResult | null>(null)
  const [useReference, setUseReference] = React.useState(false)
  const [key, setKey] = React.useState("")
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const onOpenChange = (next: boolean) => {
    if (pending) return
    setOpen(next)
    if (next) setKey(crypto.randomUUID())
  }

  const create = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const ref = useReference && reference ? { reference: reference.reference } : {}
      const result = await createStarterSiteAction({ orgId, leadId, templateId, idempotencyKey: key, ...ref })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.message ?? "Site criado.")
      setOpen(false)
      router.push(`/o/${slug}/prototypes/${result.data.prototypeId}`)
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant={primary ? "primary" : "secondary"}>
          <LayoutTemplate aria-hidden /> Criar site com modelo pronto
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-5xl">
        <form onSubmit={create} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Escolha um modelo de site</DialogTitle>
            <DialogDescription>
              Os textos usam os dados reais do lead e os serviços típicos do segmento. Todos os modelos são responsivos, com SEO revisado e fotos de banco licenciado
              quando configurado. Dá para trocar cores, fontes e seções depois, no editor.
            </DialogDescription>
          </DialogHeader>
          <div className="scroll-thin -mx-6 grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 py-1">
          <ReferencePicker
            orgId={orgId}
            result={reference}
            selected={useReference && reference !== null}
            onResult={(r) => {
              setReference(r)
              setUseReference(r !== null)
            }}
            onSelect={() => setUseReference(true)}
          />
          {recTemplates.length ? (
            <fieldset className="grid gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <legend className="mb-2 flex items-center gap-1.5 px-1 text-sm font-semibold">
                <Sparkles aria-hidden className="size-4 text-primary-text" /> Recomendados para {recommended?.segment}
              </legend>
              {recTemplates.map((t, i) => (
                <div key={t.id} className="relative">
                  {i === 0 ? <span className="absolute top-3 left-3 z-10 rounded-full bg-primary px-2 py-0.5 text-2xs font-semibold text-primary-foreground">Mais indicado</span> : null}
                  <TemplateCard
                
                template={t}
                selected={!(useReference && reference) && t.id === templateId}
                onSelect={() => {
                  setTemplateId(t.id)
                  setUseReference(false)
                }}
              />
                </div>
              ))}
            </fieldset>
          ) : null}
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">{recTemplates.length ? "Outros modelos" : reference ? "Ou escolha um dos nossos modelos" : "Modelos"}</legend>
            {(recTemplates.length ? others : STARTER_TEMPLATES).map((t) => (
              <TemplateCard
                key={t.id}
                template={t}
                selected={!(useReference && reference) && t.id === templateId}
                onSelect={() => {
                  setTemplateId(t.id)
                  setUseReference(false)
                }}
              />
            ))}
          </fieldset>
          </div>
          <DialogFooter className="-mx-6 -mb-6 border-t border-border px-6 py-4">
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner aria-hidden /> : <LayoutTemplate aria-hidden />} Criar site
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
