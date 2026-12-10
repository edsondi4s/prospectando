"use client"

import type { CatalogExample } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { Spinner } from "@leadstudio/ui/spinner"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { ArrowDown, ArrowUp, ImageIcon, ImageUp, Package, Pencil, Plus, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { prepareImage } from "@/components/editor/image-picker"
import { assetUrl, SITE_ASSETS_BUCKET } from "@/lib/site-assets"
import { createClient } from "@/lib/supabase/client"
import { deleteCatalogItemAction, registerCatalogPhotoAction, reorderCatalogItemsAction, saveCatalogItemAction } from "@/server/catalog-actions"

/** Mesmo formato de `CatalogRow` (lib/catalog), sem importar código de servidor. */
export interface CatalogManagerItem {
  id: string
  name: string
  category: string
  summary: string
  description: string
  price: string
  visible: boolean
  image: { assetId: string; path: string; width: number; height: number } | null
}

const textareaClass =
  "w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"

type Draft = Omit<CatalogManagerItem, "id"> & { id: string | null }

const EMPTY: Draft = { id: null, name: "", category: "", summary: "", description: "", price: "", visible: true, image: null }

const DEFAULT_EXAMPLE: CatalogExample = { name: "Ex.: Nome do produto ou serviço", category: "Ex.: Categoria", price: "Ex.: R$ 100,00", summary: "Ex.: Uma ou duas frases dizendo o que está incluso." }

/**
 * Cadastro dos produtos e serviços do site em formulário. As mudanças valem
 * no site publicado em até um minuto, sem publicar de novo.
 */
export function CatalogManager({
  orgId,
  prototypeId,
  items,
  hasSection,
  audience = "team",
  examples = DEFAULT_EXAMPLE,
}: {
  orgId: string
  prototypeId: string
  items: CatalogManagerItem[]
  /** O site já tem a seção de catálogo (senão os itens não aparecem). */
  hasSection: boolean
  /** No painel do cliente, o aviso pede para falar com a agência. */
  audience?: "team" | "client"
  /** Exemplos dos campos, de acordo com o segmento do negócio. */
  examples?: CatalogExample
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [pending, startTransition] = useTransition()
  const [list, setList] = useState(items)
  const [prevItems, setPrevItems] = useState(items)
  if (items !== prevItems) {
    setPrevItems(items)
    setList(items)
  }

  function move(index: number, delta: -1 | 1) {
    const next = [...list]
    const [item] = next.splice(index, 1)
    if (!item) return
    next.splice(index + delta, 0, item)
    setList(next)
    startTransition(async () => {
      const res = await reorderCatalogItemsAction({ prototypeId, ids: next.map((i) => i.id) })
      if (!res.ok) toast.error(res.error)
      router.refresh()
    })
  }

  function toggle(item: CatalogManagerItem, visible: boolean) {
    setList((l) => l.map((i) => (i.id === item.id ? { ...i, visible } : i)))
    startTransition(async () => {
      const res = await saveCatalogItemAction({ ...toInput(prototypeId, item), visible })
      if (!res.ok) toast.error(res.error)
      router.refresh()
    })
  }

  function remove(item: CatalogManagerItem) {
    if (!window.confirm(`Excluir “${item.name}” do catálogo?`)) return
    startTransition(async () => {
      const res = await deleteCatalogItemAction({ itemId: item.id })
      if (!res.ok) toast.error(res.error)
      else toast.success("Item excluído.")
      router.refresh()
    })
  }

  return (
    <div className="grid gap-4">
      {!hasSection ? (
        <Alert tone="warning">
          {audience === "client"
            ? "O site ainda não tem a seção de catálogo. Você já pode cadastrar os itens; peça à agência para incluir a seção no site para eles aparecerem."
            : "O site ainda não tem a seção de catálogo. No editor, use “Adicionar seção” e escolha “Catálogo de produtos e serviços” para os itens aparecerem."}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {list.length === 0 ? "Nenhum item cadastrado." : `${String(list.length)} ${list.length === 1 ? "item" : "itens"} · até 100`}
        </p>
        <Button onClick={() => setDraft({ ...EMPTY })} disabled={list.length >= 100}>
          <Plus /> Adicionar item
        </Button>
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={<Package />}
          title="Cadastre o primeiro produto ou serviço"
          description="Informe nome, preço, foto e descrição. Cada item ganha uma página no site e um botão que abre o WhatsApp com a mensagem pronta."
          action={<Button onClick={() => setDraft({ ...EMPTY })}><Plus /> Adicionar item</Button>}
          className="rounded-xl border border-dashed border-border"
        />
      ) : (
        <ul className="grid gap-2">
          {list.map((item, i) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-nowrap">
              <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-2">
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura de foto já otimizada
                  <img src={assetUrl(item.image.path)} alt="" className="size-full object-cover" />
                ) : (
                  <ImageIcon aria-hidden className="size-5 text-muted-foreground" />
                )}
              </div>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{item.name}</span>
                  {item.category ? <Badge>{item.category}</Badge> : null}
                  {!item.visible ? <Badge tone="warning">Oculto</Badge> : null}
                </div>
                <span className="truncate text-sm text-muted-foreground">{item.price || "Sob consulta"} · {item.summary}</span>
              </div>
              <div className="flex items-center gap-1">
                <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch checked={item.visible} onCheckedChange={(v) => toggle(item, v)} disabled={pending} aria-label={`Mostrar ${item.name} no site`} />
                  No site
                </label>
                <Button size="icon-sm" variant="ghost" aria-label={`Mover ${item.name} para cima`} disabled={pending || i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Mover ${item.name} para baixo`} disabled={pending || i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Editar ${item.name}`} onClick={() => setDraft({ ...item })}><Pencil /></Button>
                <Button size="icon-sm" variant="danger-ghost" aria-label={`Excluir ${item.name}`} disabled={pending} onClick={() => remove(item)}><Trash2 /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <ItemDialog
          examples={examples}
          orgId={orgId}
          prototypeId={prototypeId}
          draft={draft}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null)
            router.refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function toInput(prototypeId: string, d: Draft) {
  return {
    prototypeId,
    itemId: d.id,
    name: d.name,
    category: d.category,
    summary: d.summary,
    description: d.description,
    price: d.price,
    imageAssetId: d.image?.assetId ?? null,
    visible: d.visible,
  }
}

function ItemDialog({ orgId, prototypeId, draft, examples, onClose, onSaved }: { orgId: string; prototypeId: string; draft: Draft; examples: CatalogExample; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(draft)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [saving, startSaving] = useTransition()
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((f) => ({ ...f, [key]: value }))

  async function upload(file: File) {
    setError(null)
    setUploading(true)
    try {
      const img = await prepareImage(file, 1600)
      const path = `org/${orgId}/prototypes/${prototypeId}/${crypto.randomUUID()}.${img.ext}`
      const { error: upErr } = await createClient()
        .storage.from(SITE_ASSETS_BUCKET)
        .upload(path, img.blob, { contentType: img.ext === "webp" ? "image/webp" : "image/jpeg", cacheControl: "31536000", upsert: false })
      if (upErr) throw new Error("Falha no envio da foto. Tente novamente.")
      const res = await registerCatalogPhotoAction({ orgId, prototypeId, path, width: img.width, height: img.height })
      if (!res.ok) throw new Error(res.error)
      set("image", { assetId: res.data.assetId, path, width: img.width, height: img.height })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha no envio da foto.")
    } finally {
      setUploading(false)
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startSaving(async () => {
      const res = await saveCatalogItemAction(toInput(prototypeId, form))
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {})
        setError(res.error)
        return
      }
      toast.success(res.message ?? "Item salvo.")
      onSaved()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{draft.id ? "Editar item" : "Novo item"}</DialogTitle>
          <DialogDescription>O que você salvar aparece no site em até um minuto.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="-mx-6 -mb-6 flex min-h-0 flex-1 flex-col">
          <div className="scroll-thin grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 pt-1 pb-4">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Field id="ci-name" label="Nome" error={errors.name}>
            {(p) => <Input {...p} value={form.name} maxLength={80} required onChange={(e) => set("name", e.target.value)} placeholder={examples.name} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="ci-price" label="Preço" description="Ex.: R$ 80,00 ou A partir de R$ 50. Vazio = “Sob consulta”." error={errors.price}>
              {(p) => <Input {...p} value={form.price} maxLength={40} onChange={(e) => set("price", e.target.value)} placeholder={examples.price} />}
            </Field>
            <Field id="ci-category" label="Categoria (opcional)" error={errors.category}>
              {(p) => <Input {...p} value={form.category} maxLength={40} onChange={(e) => set("category", e.target.value)} placeholder={examples.category} />}
            </Field>
          </div>
          <Field id="ci-summary" label="Resumo" description="Uma ou duas frases; aparece no card." error={errors.summary}>
            {(p) => <textarea {...p} className={`${textareaClass} min-h-20`} placeholder={examples.summary} value={form.summary} maxLength={200} required onChange={(e) => set("summary", e.target.value)} />}
          </Field>
          <Field id="ci-description" label="Descrição completa (opcional)" description="Aparece na página do item. Deixe uma linha em branco entre parágrafos." error={errors.description}>
            {(p) => <textarea {...p} className={`${textareaClass} min-h-32`} value={form.description} maxLength={2000} onChange={(e) => set("description", e.target.value)} />}
          </Field>
          <div className="grid gap-2">
            <span className="text-sm font-medium">Foto</span>
            <div className="flex items-center gap-3">
              <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-2">
                {form.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura de foto já otimizada
                  <img src={assetUrl(form.image.path)} alt="" className="size-full object-cover" />
                ) : (
                  <ImageIcon aria-hidden className="size-6 text-muted-foreground" />
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" asChild disabled={uploading}>
                  <label className="cursor-pointer">
                    {uploading ? <Spinner /> : <ImageUp />} {form.image ? "Trocar foto" : "Enviar foto"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ""
                        if (file) void upload(file)
                      }} />
                  </label>
                </Button>
                {form.image ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set("image", null)}><X /> Remover</Button>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">JPG, PNG ou WebP. A foto é reduzida e otimizada antes do envio.</p>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">Mostrar no site</span>
              <span className="text-xs text-muted-foreground">Desligue para esconder sem excluir.</span>
            </span>
            <Switch checked={form.visible} onCheckedChange={(v) => set("visible", v)} />
          </label>
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-surface px-6 py-4">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving || uploading}>{saving ? <Spinner /> : null} Salvar item</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
