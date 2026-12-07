"use client"

import type { AssetImage, SiteDocument, SiteSettings } from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { ArrowLeft, Check, ChevronDown, CloudOff, History, Layers, Loader2, Monitor, Palette, Redo2, Search, Settings2, Smartphone, Tablet, Tags, Undo2, Zap } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { SitePreview } from "@/components/prototypes/site-preview"
import { createVersionAction } from "@/server/editor-actions"
import { PerformancePanel } from "./performance-panel"
import { SectionInspector } from "./section-inspector"
import { SectionsPanel } from "./sections-panel"
import { SeoPanel } from "./seo-panel"
import { SitePanel, ThemePanel } from "./theme-panel"
import { TrackingPanel, type IntegrationRow, type ScriptRow } from "./tracking-panel"
import { useEditor, type SaveStatus } from "./use-editor"

export interface SiteEditorProps {
  orgId: string
  slug: string
  prototypeId: string
  name: string
  document: SiteDocument
  settings: SiteSettings
  revision: number
  assets: AssetImage[]
  integrations: IntegrationRow[]
  scripts: ScriptRow[]
  permissions: { integrations: boolean; scripts: boolean; approveScripts: boolean }
}

type Tab = "sections" | "theme" | "site" | "seo" | "speed" | "tracking"
type Device = "desktop" | "tablet" | "mobile"

const TABS: { id: Tab; label: string; icon: typeof Layers }[] = [
  { id: "sections", label: "Seções", icon: Layers },
  { id: "theme", label: "Tema", icon: Palette },
  { id: "site", label: "Negócio", icon: Settings2 },
  { id: "seo", label: "Páginas e SEO", icon: Search },
  { id: "speed", label: "Velocidade", icon: Zap },
  { id: "tracking", label: "Pixels e scripts", icon: Tags },
]

const DEVICES: { id: Device; label: string; icon: typeof Monitor; width: number | null }[] = [
  { id: "desktop", label: "Computador", icon: Monitor, width: null },
  { id: "tablet", label: "Tablet", icon: Tablet, width: 768 },
  { id: "mobile", label: "Celular", icon: Smartphone, width: 390 },
]

function StatusLabel({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  switch (status) {
    case "saved":
      return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Check aria-hidden className="size-3.5" /> Salvo</span>
    case "dirty":
      return <span className="text-xs text-muted-foreground">Alterações não salvas</span>
    case "saving":
      return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> Salvando…</span>
    case "error":
      return (
        <button type="button" onClick={onRetry} className="flex items-center gap-1 text-xs text-danger-text underline-offset-2 hover:underline">
          <CloudOff aria-hidden className="size-3.5" /> Falha ao salvar · tentar de novo
        </button>
      )
    case "conflict":
      return <Badge tone="danger">Conflito de edição</Badge>
  }
}

export function SiteEditor(props: SiteEditorProps) {
  const editor = useEditor({ orgId: props.orgId, prototypeId: props.prototypeId, doc: props.document, settings: props.settings, revision: props.revision })
  const { doc } = editor
  // Painel aberto no acordeão (um por vez; null = todos fechados).
  const [tab, setTab] = useState<Tab | null>("sections")
  const [device, setDevice] = useState<Device>("desktop")
  const [pageId, setPageId] = useState(doc.pages[0]?.id ?? "")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [assets, setAssets] = useState(props.assets)
  const [versioning, startVersion] = useTransition()
  const previewRef = useRef<HTMLDivElement>(null)

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]
  const sections = page?.root.children ?? []
  const selectedIndex = sections.findIndex((s) => s.id === selectedId)
  const selected = selectedIndex >= 0 ? sections[selectedIndex] : undefined

  const select = useCallback((id: string | null) => {
    setSelectedId(id)
    if (id) {
      setTab("sections")
      requestAnimationFrame(() => {
        previewRef.current?.querySelector(`[data-section-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
    }
  }, [])

  // Atalhos: desfazer, refazer, salvar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, [contenteditable=true]") !== null)
      const key = e.key.toLowerCase()
      if (key === "s") {
        e.preventDefault()
        void editor.save()
      } else if (!typing && key === "z") {
        e.preventDefault()
        if (e.shiftKey) editor.redo()
        else editor.undo()
      } else if (!typing && key === "y") {
        e.preventDefault()
        editor.redo()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [editor])

  const deviceWidth = DEVICES.find((d) => d.id === device)?.width ?? null
  const mode = useMemo(
    () => ({
      interactive: false,
      editor: true,
      selectedId,
      reduceMotion: true,
      disableHeroVideo: true,
    }),
    [selectedId],
  )

  const createVersion = () =>
    startVersion(async () => {
      if (!(await editor.save())) return
      const res = await createVersionAction({ orgId: props.orgId, prototypeId: props.prototypeId })
      if (res.ok) toast.success(res.message ?? "Versão criada.")
      else toast.error(res.error)
    })

  const base = `/o/${props.slug}/prototypes/${props.prototypeId}`

  return (
    <div className="fixed inset-0 z-40 grid grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden bg-background">
      {/* Barra superior */}
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <Link href={base} className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> <span className="sr-only sm:not-sr-only">Voltar</span>
        </Link>
        <h1 className="max-w-56 truncate text-sm font-semibold">{props.name}</h1>
        <StatusLabel status={editor.status} onRetry={() => void editor.save()} />
        <div className="mx-auto flex items-center gap-2">
          {doc.pages.length > 1 ? (
            <NativeSelect aria-label="Página" value={page?.id ?? ""} className="h-8 w-44 text-xs" onChange={(e) => { setPageId(e.target.value); setSelectedId(null) }}>
              {doc.pages.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.path})</option>)}
            </NativeSelect>
          ) : null}
          <div role="radiogroup" aria-label="Tamanho da tela" className="flex rounded-full bg-surface-2 p-0.5">
            {DEVICES.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={device === d.id} title={d.label} onClick={() => setDevice(d.id)}
                className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-xs">
                <d.icon aria-hidden className="size-4" />
                <span className="sr-only">{d.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" disabled={!editor.canUndo} onClick={editor.undo}><Undo2 /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Refazer (Ctrl+Shift+Z)" title="Refazer (Ctrl+Shift+Z)" disabled={!editor.canRedo} onClick={editor.redo}><Redo2 /></Button>
          <Button size="sm" variant="secondary" disabled={versioning || editor.status === "conflict"} onClick={createVersion} title="Guarda uma cópia deste estado no histórico de versões">
            <History /> Criar versão
          </Button>
          <Button size="sm" disabled={editor.status === "saved" || editor.status === "saving" || editor.status === "conflict"} onClick={() => void editor.save()}>
            Salvar
          </Button>
        </div>
      </header>

      {editor.status === "conflict" ? (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 border-b border-border bg-danger-soft px-4 py-2 text-sm">
          Outra pessoa salvou este site enquanto você editava. Suas alterações não foram gravadas.
          <Button size="sm" onClick={() => window.location.reload()}>Recarregar a versão mais recente</Button>
        </div>
      ) : (
        <p className="border-b border-border bg-warning-soft px-4 py-1.5 text-center text-xs lg:hidden">O editor funciona melhor em telas a partir de 1024 px de largura.</p>
      )}

      <div className={cn("relative grid min-h-0 grid-cols-[minmax(240px,300px)_minmax(0,1fr)]", selected && "xl:grid-cols-[300px_minmax(0,1fr)_340px]")}>
        {/* Painel esquerdo */}
        <aside aria-label="Painéis do editor" className="min-h-0 overflow-y-auto border-r border-border bg-surface">
          {TABS.map((t) => {
            const open = tab === t.id
            return (
              <section key={t.id} className="border-b border-border">
                <h2>
                  <button
                    type="button"
                    id={`editor-trigger-${t.id}`}
                    aria-expanded={open}
                    aria-controls={`editor-panel-${t.id}`}
                    onClick={() => setTab(open ? null : t.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:relative focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      // O título do painel aberto fica preso no topo ao rolar (dá para fechar de qualquer ponto).
                      open && "sticky top-0 z-10 border-b border-border bg-surface text-foreground",
                    )}
                  >
                    <span className={cn("grid size-7 shrink-0 place-items-center rounded-md bg-surface-2", open && "bg-primary-soft text-primary-text")}>
                      <t.icon aria-hidden className="size-4" />
                    </span>
                    <span className="flex-1">{t.label}</span>
                    <ChevronDown aria-hidden className={cn("size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} />
                  </button>
                </h2>
                {open ? (
                  <div
                    id={`editor-panel-${t.id}`}
                    role="region"
                    aria-labelledby={`editor-trigger-${t.id}`}
                    className="animate-in fade-in slide-in-from-top-1 duration-200 motion-reduce:animate-none"
                  >
                    {t.id === "sections" && page ? <SectionsPanel editor={editor} pageId={page.id} selectedId={selectedId} onSelect={select} /> : null}
                    {t.id === "theme" ? <ThemePanel editor={editor} /> : null}
                    {t.id === "site" ? <SitePanel editor={editor} orgId={props.orgId} prototypeId={props.prototypeId} assets={assets} onAssetAdded={(a) => setAssets((list) => [a, ...list])} /> : null}
                    {t.id === "seo" && page ? <SeoPanel editor={editor} pageId={page.id} onPage={(id) => { setPageId(id); setSelectedId(null) }} /> : null}
                    {t.id === "speed" ? <PerformancePanel editor={editor} /> : null}
                    {t.id === "tracking" ? (
                      <TrackingPanel orgId={props.orgId} prototypeId={props.prototypeId} integrations={props.integrations} scripts={props.scripts}
                        canIntegrations={props.permissions.integrations} canScripts={props.permissions.scripts} canApprove={props.permissions.approveScripts} />
                    ) : null}
                  </div>
                ) : null}
              </section>
            )
          })}
        </aside>

        {/* Pré-visualização */}
        <main className="min-h-0 overflow-auto bg-surface-2 p-4" aria-label="Pré-visualização do site">
          <div
            ref={previewRef}
            className="mx-auto transition-[width] duration-300"
            style={{ width: deviceWidth ? `${String(deviceWidth)}px` : "100%", maxWidth: "100%" }}
            onClick={(e) => {
              const target = (e.target as HTMLElement).closest("[data-section-id]")
              if (target) select(target.getAttribute("data-section-id"))
            }}
          >
            {page ? <SitePreview theme={doc.theme} header={doc.globals.header} footer={doc.globals.footer} root={page.root} mode={mode} /> : null}
          </div>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Clique numa seção para editar. Seções ocultas na tela atual aparecem esmaecidas. Animações e vídeo ficam pausados no editor.
          </p>
        </main>

        {/* Painel da seção */}
        {selected && page ? (
          <aside aria-label="Seção selecionada" className="absolute inset-y-0 right-0 z-20 w-[min(340px,100%)] overflow-y-auto border-l border-border bg-surface shadow-xl xl:static xl:w-auto xl:shadow-none">
            <SectionInspector editor={editor} pageId={page.id} section={selected} index={selectedIndex} orgId={props.orgId} prototypeId={props.prototypeId}
              assets={assets} onAssetAdded={(a) => setAssets((list) => [a, ...list])} onClose={() => setSelectedId(null)} />
          </aside>
        ) : null}
      </div>
    </div>
  )
}
