"use client"

import { FONT_CATALOG, STARTER_TEMPLATES, type StarterTemplate, type StarterTemplateId } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@leadstudio/ui/dialog"
import { Spinner } from "@leadstudio/ui/spinner"
import { toast } from "@leadstudio/ui/toaster"
import { Check, LayoutTemplate } from "lucide-react"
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
export function StarterTemplatePicker({ orgId, slug, leadId, primary }: { orgId: string; slug: string; leadId: string; primary: boolean }) {
  const [open, setOpen] = React.useState(false)
  const [templateId, setTemplateId] = React.useState<StarterTemplateId>("editorial")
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <form onSubmit={create} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Escolha um modelo de site</DialogTitle>
            <DialogDescription>
              Os textos usam os dados reais do lead e os serviços típicos do segmento. Todos os modelos são responsivos, com SEO revisado e fotos de banco licenciado
              quando configurado. Dá para trocar cores, fontes e seções depois, no editor.
            </DialogDescription>
          </DialogHeader>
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
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">{reference ? "Ou escolha um dos nossos modelos" : "Modelos"}</legend>
            {STARTER_TEMPLATES.map((t) => (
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
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner aria-hidden /> : <LayoutTemplate aria-hidden />} Criar site
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
