"use client"

import { FONT_CATALOG, templateFromReference, type VisualReference } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Input } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { Spinner } from "@leadstudio/ui/spinner"
import { Check, Globe, X } from "lucide-react"
import * as React from "react"
import { analyzeReferenceAction, type ReferenceResult } from "@/server/reference-actions"
import { TemplateThumb } from "./starter-template-thumb"

/**
 * Site de referência: o usuário cola o endereço, o servidor lê o estilo
 * (cores, fontes, menu, animações, efeitos, ordem das seções) e mostra o que
 * encontrou antes de criar. O conteúdo é sempre o do cliente.
 */
export function ReferencePicker({
  orgId,
  result,
  selected,
  onResult,
  onSelect,
}: {
  orgId: string
  result: ReferenceResult | null
  selected: boolean
  onResult: (r: ReferenceResult | null) => void
  onSelect: () => void
}) {
  const [url, setUrl] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  const analyze = () => {
    if (url.trim().length < 4 || pending) return
    setError(null)
    startTransition(async () => {
      const res = await analyzeReferenceAction({ orgId, url })
      if (!res.ok) {
        setError(res.error)
        return
      }
      onResult(res.data)
      onSelect()
    })
  }

  return (
    <section aria-labelledby="ref-title" className="grid gap-3 rounded-lg border border-dashed p-3">
      <div className="grid gap-1">
        <h3 id="ref-title" className="flex items-center gap-2 text-sm font-semibold">
          <Globe aria-hidden className="size-4" /> Usar o visual de outro site (opcional)
        </h3>
        <p className="text-xs text-muted-foreground">
          Cole o endereço de um site que você gosta. Copiamos o estilo visual (cores, fontes, menu, animações, efeitos e ordem das seções). Textos, fotos, logotipo e
          marca dele não são usados: o conteúdo é sempre o do seu cliente.
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="ref-url">Endereço do site de referência</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="ref-url"
            inputMode="url"
            autoComplete="url"
            placeholder="exemplo.com.br"
            className="min-w-0 flex-1"
            value={url}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "ref-error" : undefined}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                analyze()
              }
            }}
          />
          <Button type="button" variant="secondary" onClick={analyze} disabled={pending || url.trim().length < 4}>
            {pending ? <Spinner aria-hidden /> : <Globe aria-hidden />} {pending ? "Lendo o site…" : "Ler estilo"}
          </Button>
        </div>
        {error ? (
          <p id="ref-error" role="alert" className="text-xs text-danger-text">
            {error}
          </p>
        ) : null}
      </div>
      {result ? <ReferenceCard result={result} selected={selected} onSelect={onSelect} onRemove={() => onResult(null)} /> : null}
    </section>
  )
}

function Swatch({ color, label }: { color: string; label: string }) {
  return <span title={`${label}: ${color}`} className="block size-5 rounded-full border border-border" style={{ background: color }} />
}

function ReferenceCard({ result, selected, onSelect, onRemove }: { result: ReferenceResult; selected: boolean; onSelect: () => void; onRemove: () => void }) {
  const ref: VisualReference = result.reference
  const template = React.useMemo(() => templateFromReference(ref), [ref])
  return (
    <div className={cn("grid gap-3 rounded-lg border p-2 sm:grid-cols-[220px_1fr]", selected ? "border-primary bg-primary/5" : "")}>
      <label className="grid cursor-pointer gap-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
        <input type="radio" name="starter-template" value="referencia" checked={selected} onChange={onSelect} className="sr-only" />
        <TemplateThumb template={template} />
        <span className="flex items-center justify-between gap-2 px-0.5 text-sm font-semibold">
          Estilo de {ref.host}
          {selected ? <Check aria-hidden className="size-4 text-primary-text" /> : null}
        </span>
      </label>
      <div className="grid content-start gap-2 text-xs">
        <div className="flex items-center gap-1.5" aria-label="Cores encontradas">
          <Swatch color={ref.colors.background} label="Fundo" />
          <Swatch color={ref.colors.surface} label="Superfície" />
          <Swatch color={ref.colors.text} label="Texto" />
          <Swatch color={ref.colors.primary} label="Principal" />
          <Swatch color={ref.colors.accent} label="Destaque" />
          <span className="ml-1 text-muted-foreground">
            {FONT_CATALOG[ref.heading].label} + {FONT_CATALOG[ref.body].label}
          </span>
        </div>
        <ul className="grid list-disc gap-1 pl-4 text-muted-foreground">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        {result.warnings.map((w) => (
          <Alert key={w} tone="warning">
            {w}
          </Alert>
        ))}
        <p className="text-muted-foreground">Depois de criado, tudo pode ser ajustado no editor (Tema → Animações e botões).</p>
        <Button type="button" size="sm" variant="ghost" className="w-fit" onClick={onRemove}>
          <X aria-hidden /> Remover referência
        </Button>
      </div>
    </div>
  )
}
