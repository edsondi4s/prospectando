"use client"

import {
  applyCatalogItems,
  CATALOG_SAMPLE_ENTRIES,
  composeContextFor,
  findSection,
  sectionSource,
  setSectionPhoto,
  updateSection,
  type AssetImage,
  type CatalogEntry,
  type SiteDocument,
  type SiteSettings,
} from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { ArrowLeft, Check, ChevronDown, CloudOff, History, ImageIcon, Layers, Loader2, Monitor, Package, Palette, Redo2, Rocket, Settings2, Smartphone, Tablet, Undo2 } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { SitePreview } from "@/components/prototypes/site-preview"
import { clientPublishDraftAction } from "@/server/client-portal-actions"
import { createVersionAction } from "@/server/editor-actions"
import { ImagePicker } from "./image-picker"
import { imageKey, matchEditable, setAt, type ContentPath } from "./inline-edit"
import { imageSlots, SectionInspector } from "./section-inspector"
import { SectionsPanel } from "./sections-panel"
import { TemplateSwitcher } from "./template-switcher"
import { SitePanel, ThemePanel } from "./theme-panel"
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
  /** Configurações do site (domínio, SEO, pixels…): só depois de publicado. */
  settingsHref?: string
  /** Itens do catálogo cadastrados (a prévia mostra exemplos enquanto não houver). */
  catalog?: CatalogEntry[]
  /** Formulário de cadastro do catálogo. */
  catalogHref?: string
  /** Para onde o "Voltar" leva (padrão: página do protótipo na agência). */
  backHref?: string
  /** Cliente com editor avançado: botão que publica o rascunho salvo. */
  clientPublish?: boolean
}

type Tab = "sections" | "theme" | "logo"
type Device = "desktop" | "tablet" | "mobile"

const TABS: { id: Tab; label: string; icon: typeof Layers }[] = [
  { id: "sections", label: "Seções", icon: Layers },
  { id: "theme", label: "Tema", icon: Palette },
  { id: "logo", label: "Logotipo", icon: ImageIcon },
]

const DEVICES: { id: Device; label: string; icon: typeof Monitor; width: number | null }[] = [
  { id: "desktop", label: "Computador", icon: Monitor, width: null },
  { id: "tablet", label: "Tablet", icon: Tablet, width: 768 },
  { id: "mobile", label: "Celular", icon: Smartphone, width: 390 },
]

export function StatusLabel({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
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
  const [publishing, startPublish] = useTransition()
  const previewRef = useRef<HTMLDivElement>(null)
  // Edição direta na prévia: foto escolhida ao clicar e contador para remontar a prévia após editar um texto.
  const [picking, setPicking] = useState<{ sectionId: string; slot: string; label: string } | null>(null)
  const [previewKey, setPreviewKey] = useState(0)

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]
  // Catálogo: o editor guarda só o visual; os itens vêm do cadastro (ou exemplos na prévia).
  const catalog = props.catalog
  const previewRoot = useMemo(() => {
    if (!page) return null
    const entries = catalog && catalog.length > 0 ? catalog : CATALOG_SAMPLE_ENTRIES
    return applyCatalogItems([page], entries, composeContextFor(doc))[0]?.root ?? page.root
  }, [page, doc, catalog])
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
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') !== null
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

  /** Torna o texto clicado editável ali mesmo; Enter ou clicar fora grava, Esc cancela. */
  const startInline = (el: HTMLElement, sectionId: string, path: ContentPath) => {
    const original = el.textContent.trim()
    let done = false
    try {
      el.contentEditable = "plaintext-only"
    } catch {
      el.contentEditable = "true"
    }
    el.classList.add("inline-editing")
    el.spellcheck = true
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    const finish = (save: boolean) => {
      if (done) return
      done = true
      el.removeEventListener("blur", onBlur)
      el.removeEventListener("keydown", onKey)
      el.removeAttribute("contenteditable")
      el.classList.remove("inline-editing")
      const text = el.innerText.replace(/\s+/g, " ").trim()
      if (save && text && text !== original && page) {
        editor.apply((d) => {
          const node = findSection(d, page.id, sectionId)
          const src = node ? sectionSource(node) : null
          return src ? updateSection(d, page.id, sectionId, { content: setAt(src.content, path, text) }) : d
        })
      }
      // Recria a prévia a partir do documento (o React volta a controlar o texto).
      setPreviewKey((k) => k + 1)
    }
    const onBlur = () => finish(true)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        el.blur()
      } else if (e.key === "Escape") {
        e.preventDefault()
        finish(false)
      }
    }
    el.addEventListener("blur", onBlur)
    el.addEventListener("keydown", onKey)
  }

  const onPreviewClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('[contenteditable]:not([contenteditable="false"])')) return
    const sectionEl = target.closest("[data-section-id]")
    const id = sectionEl?.getAttribute("data-section-id")
    if (!sectionEl || !id) return
    select(id)
    const node = sections.find((s) => s.id === id)
    const src = node ? sectionSource(node) : null
    if (!src) return
    const img = target.closest("img, [role=img]")
    if (img && sectionEl.contains(img)) {
      const key = imageKey(img)
      const slot = imageSlots(src).find((s) => s.slot === key)
      if (slot) {
        setPicking({ sectionId: id, ...slot })
        return
      }
    }
    const match = matchEditable(target, sectionEl, src.content)
    if (match) startInline(match.el, id, match.leaf.path)
  }

  const createVersion = () =>
    startVersion(async () => {
      if (!(await editor.save())) return
      const res = await createVersionAction({ orgId: props.orgId, prototypeId: props.prototypeId })
      if (res.ok) toast.success(res.message ?? "Versão criada.")
      else toast.error(res.error)
    })

  const base = props.backHref ?? `/o/${props.slug}/prototypes/${props.prototypeId}`

  const publishClient = () =>
    startPublish(async () => {
      if (!(await editor.save())) return
      const res = await clientPublishDraftAction({ prototypeId: props.prototypeId })
      if (res.ok) toast.success(res.message ?? "Publicado.")
      else toast.error(res.error)
    })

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
          <TemplateSwitcher editor={editor} />
          {props.catalogHref ? (
            <Button size="sm" variant="ghost" asChild title="Cadastro dos produtos e serviços (formulário)">
              <Link href={props.catalogHref} onClick={() => void editor.save()}>
                <Package /> <span className="sr-only xl:not-sr-only">Catálogo</span>
              </Link>
            </Button>
          ) : null}
          {props.settingsHref ? (
            <Button size="sm" variant="ghost" asChild title="Domínio, páginas e SEO, ícone, velocidade, pixels e scripts">
              <Link href={props.settingsHref} onClick={() => void editor.save()}>
                <Settings2 /> <span className="sr-only xl:not-sr-only">Configurações</span>
              </Link>
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" disabled={versioning || editor.status === "conflict"} onClick={createVersion} title="Guarda uma cópia deste estado no histórico de versões">
            <History /> Criar versão
          </Button>
          <Button size="sm" variant={props.clientPublish ? "secondary" : "primary"} disabled={editor.status === "saved" || editor.status === "saving" || editor.status === "conflict"} onClick={() => void editor.save()}>
            Salvar
          </Button>
          {props.clientPublish ? (
            <Button size="sm" loading={publishing} disabled={editor.status === "conflict"} onClick={publishClient} title="Coloca no ar exatamente o que está no editor">
              <Rocket /> Publicar
            </Button>
          ) : null}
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
                    {t.id === "logo" ? <SitePanel part="logo" editor={editor} orgId={props.orgId} prototypeId={props.prototypeId} assets={assets} onAssetAdded={(a) => setAssets((list) => [a, ...list])} /> : null}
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
            className="inline-edit mx-auto transition-[width] duration-300"
            style={{ width: deviceWidth ? `${String(deviceWidth)}px` : "100%", maxWidth: "100%" }}
            onClick={onPreviewClick}
          >
            {previewRoot ? <SitePreview key={previewKey} theme={doc.theme} header={doc.globals.header} footer={doc.globals.footer} root={previewRoot} mode={mode} /> : null}
          </div>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Clique num texto para editar ali mesmo (Enter grava, Esc cancela) ou numa foto para trocar. Seções ocultas na tela atual aparecem esmaecidas. Animações e vídeo ficam pausados no editor.
          </p>
        </main>

        {picking && page ? (
          <ImagePicker open onOpenChange={(o) => !o && setPicking(null)} orgId={props.orgId} prototypeId={props.prototypeId} assets={assets}
            onAssetAdded={(a) => setAssets((list) => [a, ...list])} title={`Trocar ${picking.label.toLowerCase()}`}
            onPick={(photo) => editor.apply((d) => setSectionPhoto(d, page.id, picking.sectionId, picking.slot, photo))} />
        ) : null}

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
