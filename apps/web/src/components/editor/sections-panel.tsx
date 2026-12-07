"use client"

import {
  composeContextFor,
  composeSection,
  defaultSectionContent,
  duplicateSection,
  insertSection,
  moveSection,
  removeSection,
  SECTION_KINDS,
  SECTION_LABELS,
  SECTION_VARIANTS,
  sectionSource,
  type SectionKind,
  type SiteDocument,
  type SiteNode,
} from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Copy, Monitor, Plus, Smartphone, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import type * as React from "react"
import type { EditorApi } from "./use-editor"
import { FooterStyleControls, MenuStyleControls } from "./theme-panel"
import { SectionThumb } from "./variant-preview"

export function sectionTitle(node: SiteNode): string {
  const src = sectionSource(node)
  if (src) {
    const c = src.content as Record<string, unknown>
    const text = [c.headline, c.heading].find((x): x is string => typeof x === "string")
    return text ?? SECTION_LABELS[src.kind]
  }
  return node.type === "section" && node.props.label ? node.props.label : "Seção"
}

export function SectionsPanel({
  editor,
  pageId,
  selectedId,
  onSelect,
}: {
  editor: EditorApi
  pageId: string
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const page = editor.doc.pages.find((p) => p.id === pageId)
  const sections = page?.root.children ?? []
  const [adding, setAdding] = useState(false)
  const selectedIndex = sections.findIndex((s) => s.id === selectedId)

  return (
    <div className="grid gap-3 p-3">
      <ChromeBlock title="Menu" hint="Estilo, cor e botão do cabeçalho">
        <MenuStyleControls editor={editor} />
      </ChromeBlock>
      <ol className="grid gap-1.5" aria-label="Seções da página">
        {sections.map((s, i) => {
          const src = sectionSource(s)
          const variant = src ? SECTION_VARIANTS[src.kind].find((v) => v.id === src.variant)?.label : null
          const hideMobile = Boolean(s.style?.base.hidden)
          const hideDesktop = Boolean(s.style?.lg?.hidden)
          const active = s.id === selectedId
          return (
            <li key={s.id}
              className={cn("group grid gap-1 rounded-lg border px-2.5 py-2 transition-colors", active ? "border-primary bg-primary-soft/40" : "border-border hover:bg-surface-2")}>
              <button type="button" className="grid min-w-0 gap-0.5 text-left" aria-current={active ? "true" : undefined} onClick={() => onSelect(s.id)}>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {i + 1}. {src ? SECTION_LABELS[src.kind] : "Seção antiga"}
                  {variant ? <span>· {variant}</span> : null}
                </span>
                <span className="truncate text-sm font-medium">{sectionTitle(s)}</span>
              </button>
              <div className="flex items-center justify-between">
                <span className="flex gap-1">
                  {hideMobile ? <Badge tone="warning"><Smartphone aria-hidden /> oculta</Badge> : null}
                  {hideDesktop ? <Badge tone="warning"><Monitor aria-hidden /> oculta</Badge> : null}
                </span>
                <span className="flex items-center opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <Button size="icon-sm" variant="ghost" aria-label={`Mover seção ${String(i + 1)} para cima`} disabled={i === 0}
                    onClick={() => editor.apply((d) => moveSection(d, pageId, s.id, -1))}><ArrowUp /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Mover seção ${String(i + 1)} para baixo`} disabled={i === sections.length - 1}
                    onClick={() => editor.apply((d) => moveSection(d, pageId, s.id, 1))}><ArrowDown /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Duplicar seção ${String(i + 1)}`}
                    onClick={() => editor.apply((d) => duplicateSection(d, pageId, s.id))}><Copy /></Button>
                  <Button size="icon-sm" variant="danger-ghost" aria-label={`Excluir seção ${String(i + 1)}`} disabled={sections.length <= 1}
                    onClick={() => {
                      if (editor.apply((d) => removeSection(d, pageId, s.id)) && active) onSelect(null)
                    }}><Trash2 /></Button>
                </span>
              </div>
            </li>
          )
        })}
      </ol>
      <Button variant="secondary" onClick={() => setAdding(true)}><Plus /> Adicionar seção</Button>
      <ChromeBlock title="Rodapé" hint="Disposição, cor e textos do rodapé">
        <FooterStyleControls editor={editor} />
      </ChromeBlock>
      <p className="text-xs text-muted-foreground">
        {selectedIndex >= 0 ? `A nova seção entra depois da seção ${String(selectedIndex + 1)}.` : "A nova seção entra no fim da página."} Excluiu sem querer? Use Desfazer (Ctrl+Z).
      </p>
      {adding ? (
        <AddSectionDialog doc={editor.doc} onClose={() => setAdding(false)}
          onAdd={(kind, variant) => {
            let created: string | null = null
            const ok = editor.apply((d) => {
              const res = insertSection(d, pageId, selectedIndex >= 0 ? selectedIndex + 1 : sections.length, kind, { variant })
              created = res.sectionId
              return res.doc
            })
            setAdding(false)
            if (ok && created) onSelect(created)
          }} />
      ) : null}
    </div>
  )
}

/** Menu e rodapé: aparecem em todas as páginas, abertos e fechados como sanfona. */
function ChromeBlock({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-md border border-border bg-surface-2/50">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="grid">
          <span className="text-sm font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
        <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-3 py-3">{children}</div>
    </details>
  )
}

function AddSectionDialog({ doc, onClose, onAdd }: { doc: SiteDocument; onClose: () => void; onAdd: (kind: SectionKind, variant: string) => void }) {
  const [kind, setKind] = useState<SectionKind | null>(null)
  const previews = useMemo(() => {
    if (!kind) return []
    const ctx = composeContextFor(doc)
    const content = defaultSectionContent(kind, doc.business)
    return SECTION_VARIANTS[kind].map((v) => ({ ...v, node: composeSection(kind, content, ctx, false, { variant: v.id }) }))
  }, [doc, kind])

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{kind ? `${SECTION_LABELS[kind]}: escolha o modelo` : "Adicionar seção"}</DialogTitle>
          <DialogDescription>
            {kind ? "Os textos iniciais são um ponto de partida: edite-os no painel da seção." : "Escolha o tipo de seção. Em seguida você escolhe entre os modelos visuais."}
          </DialogDescription>
        </DialogHeader>
        {kind ? (
          <div className="grid gap-3">
            <Button variant="ghost" size="sm" className="w-fit" onClick={() => setKind(null)}><ArrowLeft /> Tipos de seção</Button>
            <div className="grid max-h-[60vh] grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {previews.map((v) => (
                <button key={v.id} type="button" onClick={() => onAdd(kind, v.id)}
                  className="grid gap-2 rounded-lg border border-border p-2 text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary">
                  <SectionThumb theme={doc.theme} node={v.node} height={160} />
                  <span className="grid gap-0.5 px-1 pb-1">
                    <span className="text-sm font-medium">{v.label}</span>
                    <span className="text-xs text-muted-foreground">{v.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SECTION_KINDS.map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)}
                className="grid gap-1 rounded-lg border border-border p-3 text-left transition-colors hover:border-primary hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary">
                <span className="text-sm font-medium">{SECTION_LABELS[k]}</span>
                <span className="text-xs text-muted-foreground">{SECTION_VARIANTS[k].length} modelos</span>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
