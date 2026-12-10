"use client"

import {
  applyCatalogItems,
  composeContextFor,
  findSection,
  sectionSource,
  setSectionPhoto,
  updateBusiness,
  updateSection,
  type CatalogEntry,
  type SiteDocument,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { Building2, Loader2, Monitor, MousePointerClick, Smartphone, Undo2, UploadCloud } from "lucide-react"
import { useRouter } from "next/navigation"
import { useMemo, useRef, useState, useTransition } from "react"
import { imageKey, matchEditable, setAt, type ContentPath } from "@/components/editor/inline-edit"
import { prepareImage } from "@/components/editor/image-picker"
import { imageSlots } from "@/components/editor/section-inspector"
import { SitePreview } from "@/components/prototypes/site-preview"
import { SITE_ASSETS_BUCKET } from "@/lib/site-assets"
import { createClient } from "@/lib/supabase/client"
import { registerCatalogPhotoAction } from "@/server/catalog-actions"
import { clientPublishAction } from "@/server/client-portal-actions"

type Business = SiteDocument["business"]
type BusinessField = "name" | "phone" | "email" | "address" | "city" | "state"

const BUSINESS_FIELDS: { key: BusinessField; label: string; hint?: string; type?: string; max: number }[] = [
  { key: "name", label: "Nome do negócio", max: 120 },
  { key: "phone", label: "Telefone / WhatsApp", hint: "Usado nos botões de WhatsApp e de ligação do site.", type: "tel", max: 40 },
  { key: "email", label: "E-mail", type: "email", max: 254 },
  { key: "address", label: "Endereço", max: 400 },
  { key: "city", label: "Cidade", max: 120 },
  { key: "state", label: "Estado (UF)", max: 80 },
]

/**
 * Editor simplificado do cliente: clicar num texto para trocar, clicar numa
 * foto para enviar outra e ajustar os dados de contato. "Publicar" envia ao
 * servidor, que aplica só essas mudanças sobre o site no ar.
 */
export function ClientSiteEditor({
  orgId,
  prototypeId,
  versionId,
  document: initial,
  catalog,
}: {
  orgId: string
  prototypeId: string
  versionId: string
  document: SiteDocument
  catalog: CatalogEntry[]
}) {
  const router = useRouter()
  const [doc, setDoc] = useState(initial)
  const [history, setHistory] = useState<SiteDocument[]>([])
  const [pageId, setPageId] = useState(initial.pages[0]?.id ?? "")
  const [view, setView] = useState<"site" | "business">("site")
  const [mobile, setMobile] = useState(false)
  const [previewKey, setPreviewKey] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [publishing, startPublish] = useTransition()
  const [business, setBusiness] = useState<Business>(initial.business)
  const fileRef = useRef<HTMLInputElement>(null)
  const picking = useRef<{ sectionId: string; slot: string } | null>(null)

  const dirty = history.length > 0
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]
  const previewRoot = useMemo(() => (page ? applyCatalogItems([page], catalog, composeContextFor(doc))[0]?.root ?? page.root : null), [page, doc, catalog])
  const mode = useMemo(() => ({ interactive: false, editor: true, selectedId: null, reduceMotion: true, disableHeroVideo: true }), [])

  const apply = (fn: (d: SiteDocument) => SiteDocument) => {
    let next: SiteDocument
    try {
      next = fn(doc)
    } catch {
      toast.error("Esse texto ficou grande demais. Tente uma versão mais curta.")
      return
    }
    if (next === doc) return
    setHistory((h) => [...h.slice(-49), doc])
    setDoc(next)
  }

  const undo = () => {
    const prev = history.at(-1)
    if (!prev) return
    setHistory((h) => h.slice(0, -1))
    setDoc(prev)
    setBusiness(prev.business)
    setPreviewKey((k) => k + 1)
  }

  const startInline = (el: HTMLElement, sectionId: string, path: ContentPath) => {
    if (!page) return
    const original = el.textContent.trim()
    let done = false
    try {
      el.contentEditable = "plaintext-only"
    } catch {
      el.contentEditable = "true"
    }
    el.classList.add("inline-editing")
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
      if (save && text && text !== original) {
        apply((d) => {
          const node = findSection(d, page.id, sectionId)
          const src = node ? sectionSource(node) : null
          return src ? updateSection(d, page.id, sectionId, { content: setAt(src.content, path, text) }) : d
        })
      }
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
    e.preventDefault()
    const sectionEl = target.closest("[data-section-id]")
    const id = sectionEl?.getAttribute("data-section-id")
    const node = id ? page?.root.children?.find((s) => s.id === id) : undefined
    const src = node ? sectionSource(node) : null
    if (!sectionEl || !id || !src || src.kind === "catalog") return
    const img = target.closest("img, [role=img]")
    if (img && sectionEl.contains(img)) {
      const key = imageKey(img)
      const slot = imageSlots(src).find((s) => s.slot === key)
      if (slot) {
        picking.current = { sectionId: id, slot: slot.slot }
        fileRef.current?.click()
        return
      }
    }
    const match = matchEditable(target, sectionEl, src.content)
    if (match) startInline(match.el, id, match.leaf.path)
  }

  const onFile = async (file: File | undefined) => {
    const target = picking.current
    if (!file || !target || !page) return
    setUploading(true)
    try {
      const img = await prepareImage(file, 1920)
      const path = `org/${orgId}/prototypes/${prototypeId}/${crypto.randomUUID()}.${img.ext}`
      const { error } = await createClient()
        .storage.from(SITE_ASSETS_BUCKET)
        .upload(path, img.blob, { contentType: img.ext === "webp" ? "image/webp" : "image/jpeg", cacheControl: "31536000", upsert: false })
      if (error) throw new Error("Falha no envio da foto. Tente novamente.")
      const res = await registerCatalogPhotoAction({ orgId, prototypeId, path, width: img.width, height: img.height })
      if (!res.ok) throw new Error(res.error)
      apply((d) => setSectionPhoto(d, page.id, target.sectionId, target.slot, { kind: "asset", assetId: res.data.assetId, path, width: img.width, height: img.height }))
      setPreviewKey((k) => k + 1)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível enviar a foto.")
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const applyBusiness = () => {
    const next: Business = { name: business.name.trim() }
    for (const f of BUSINESS_FIELDS) {
      if (f.key === "name") continue
      const v = (business[f.key] ?? "").trim()
      if (v) next[f.key] = v
    }
    if (!next.name) {
      toast.error("Informe o nome do negócio.")
      return
    }
    for (const key of ["category"] as const) if (doc.business[key]) next[key] = doc.business[key]
    apply((d) => updateBusiness(d, next))
    setPreviewKey((k) => k + 1)
    toast.success("Dados aplicados na prévia. Clique em “Publicar alterações” para colocar no ar.")
  }

  const publish = () =>
    startPublish(async () => {
      const res = await clientPublishAction({ prototypeId, versionId, document: doc })
      if (res.ok) {
        toast.success(res.message ?? "Publicado.")
        setHistory([])
        router.refresh()
      } else toast.error(res.error)
    })

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2">
        <div role="tablist" aria-label="O que editar" className="flex rounded-lg bg-surface-2 p-0.5">
          <button type="button" role="tab" aria-selected={view === "site"} onClick={() => setView("site")}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground aria-selected:bg-surface aria-selected:text-foreground aria-selected:shadow-xs">
            <MousePointerClick aria-hidden className="size-4" /> Textos e fotos
          </button>
          <button type="button" role="tab" aria-selected={view === "business"} onClick={() => setView("business")}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground aria-selected:bg-surface aria-selected:text-foreground aria-selected:shadow-xs">
            <Building2 aria-hidden className="size-4" /> Dados do negócio
          </button>
        </div>
        {doc.pages.length > 1 ? (
          <NativeSelect aria-label="Página" value={page?.id ?? ""} className="h-8 w-44 text-xs" onChange={(e) => setPageId(e.target.value)}>
            {doc.pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </NativeSelect>
        ) : null}
        <Button size="icon-sm" variant="ghost" aria-label={mobile ? "Ver como computador" : "Ver como celular"} title={mobile ? "Ver como computador" : "Ver como celular"} onClick={() => setMobile((m) => !m)}>
          {mobile ? <Monitor /> : <Smartphone />}
        </Button>
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:ml-auto sm:w-auto">
          {uploading ? <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /> Enviando foto…</span> : null}
          {dirty ? <span className="hidden text-xs text-muted-foreground md:inline">Alterações não publicadas</span> : null}
          <Button size="sm" variant="ghost" disabled={!dirty || publishing} onClick={undo}><Undo2 /> Desfazer</Button>
          <Button size="sm" disabled={!dirty || publishing || uploading} loading={publishing} onClick={publish}><UploadCloud /> Publicar alterações</Button>
        </div>
      </div>

      {view === "business" ? (
        <div className="grid gap-4 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2">
          {BUSINESS_FIELDS.map((f) => (
            <Field key={f.key} id={`biz-${f.key}`} label={f.label} description={f.hint} className={f.key === "address" ? "sm:col-span-2" : undefined}>
              {(p) => <Input {...p} type={f.type ?? "text"} maxLength={f.max} value={business[f.key] ?? ""} onChange={(e) => setBusiness((b) => ({ ...b, [f.key]: e.target.value }))} />}
            </Field>
          ))}
          <div className="flex justify-end sm:col-span-2">
            <Button variant="secondary" onClick={applyBusiness}>Aplicar na prévia</Button>
          </div>
        </div>
      ) : (
        <Alert tone="info">
          Clique num texto do site para editar ali mesmo (Enter grava, Esc cancela) ou numa foto para enviar outra. Depois, clique em <strong>Publicar alterações</strong>.
        </Alert>
      )}

      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void onFile(e.target.files?.[0])} />

      <div className="overflow-hidden rounded-xl border border-border bg-surface-2 p-2 sm:p-4">
        <div className="inline-edit mx-auto overflow-hidden rounded-lg shadow-sm transition-[width] duration-300" style={{ width: mobile ? "390px" : "100%", maxWidth: "100%" }} onClick={onPreviewClick}>
          {previewRoot ? <SitePreview key={previewKey} theme={doc.theme} header={doc.globals.header} footer={doc.globals.footer} root={previewRoot} mode={mode} /> : null}
        </div>
      </div>
    </div>
  )
}
