"use client"

import type { AssetImage, Photo } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Spinner } from "@leadstudio/ui/spinner"
import { cn } from "@leadstudio/ui/cn"
import { ImageUp } from "lucide-react"
import { useState } from "react"
import { assetUrl, SITE_ASSETS_BUCKET, stockSrc } from "@/lib/site-assets"
import { createClient } from "@/lib/supabase/client"
import { pickStockPhotoAction, registerAssetAction, searchStockPhotosAction } from "@/server/editor-actions"
import { StockSearch } from "./stock-search"

/** Miniatura de uma foto (enviada ou do banco licenciado). */
export function photoThumbUrl(photo: Photo): string {
  return photo.kind === "asset" ? assetUrl(photo.path) : stockSrc(photo.url, 400)
}

const MAX_SIDE = 2000
const MAX_INPUT_BYTES = 20 * 1024 * 1024
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const ACCEPT = ["image/jpeg", "image/png", "image/webp"]

/**
 * Prepara a imagem no navegador: reduz para no máximo 2000 px no maior lado e
 * converte para WebP (o arquivo original não sai do computador). Também
 * calcula a cor média, exibida enquanto a foto carrega.
 */
export async function prepareImage(file: File, maxSide = MAX_SIDE): Promise<{ blob: Blob; ext: "webp" | "jpg"; width: number; height: number; avgColor: string }> {
  if (!ACCEPT.includes(file.type)) throw new Error("Formato não suportado. Use JPG, PNG ou WebP.")
  if (file.size > MAX_INPUT_BYTES) throw new Error("Imagem acima de 20 MB.")
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Seu navegador não conseguiu processar a imagem.")
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const probe = document.createElement("canvas")
  probe.width = 1
  probe.height = 1
  const pctx = probe.getContext("2d")
  pctx?.drawImage(canvas, 0, 0, 1, 1)
  const [r = 0, g = 0, b = 0] = pctx ? Array.from(pctx.getImageData(0, 0, 1, 1).data) : []
  const avgColor = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`

  const encode = (type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  for (const quality of [0.82, 0.7, 0.55]) {
    const webp = await encode("image/webp", quality)
    if (webp && webp.type === "image/webp" && webp.size <= MAX_UPLOAD_BYTES) return { blob: webp, ext: "webp", width, height, avgColor }
    if (!webp || webp.type !== "image/webp") {
      const jpg = await encode("image/jpeg", quality)
      if (jpg && jpg.size <= MAX_UPLOAD_BYTES) return { blob: jpg, ext: "jpg", width, height, avgColor }
    }
  }
  throw new Error("Não foi possível reduzir a imagem para menos de 5 MB.")
}

type Tab = "uploads" | "upload" | "stock"

export function ImagePicker({
  open,
  onOpenChange,
  orgId,
  prototypeId,
  assets,
  onAssetAdded,
  onPick,
  title,
  description = "Use fotos do próprio negócio ou de um banco licenciado (com crédito ao autor).",
  allowStock = true,
  maxSide = MAX_SIDE,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  prototypeId: string
  assets: AssetImage[]
  onAssetAdded: (asset: AssetImage) => void
  onPick: (photo: Photo) => void
  title: string
  description?: string
  /** Logotipo: só imagem enviada (banco de fotos não faz sentido). */
  allowStock?: boolean
  /** Maior lado após a otimização no navegador. */
  maxSide?: number
}) {
  const [tab, setTab] = useState<Tab>(assets.length > 0 ? "uploads" : "upload")
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  const pick = (photo: Photo) => {
    onPick(photo)
    onOpenChange(false)
  }

  async function upload(file: File) {
    setError(null)
    setUploading(true)
    try {
      const img = await prepareImage(file, maxSide)
      const path = `org/${orgId}/prototypes/${prototypeId}/${crypto.randomUUID()}.${img.ext}`
      const { error: upErr } = await createClient()
        .storage.from(SITE_ASSETS_BUCKET)
        .upload(path, img.blob, { contentType: img.ext === "webp" ? "image/webp" : "image/jpeg", cacheControl: "31536000", upsert: false })
      if (upErr) throw new Error("Falha no envio. Verifique sua permissão e tente novamente.")
      const res = await registerAssetAction({ orgId, prototypeId, path, width: img.width, height: img.height })
      if (!res.ok) throw new Error(res.error)
      const asset: AssetImage = { kind: "asset", assetId: res.data.assetId, path, width: img.width, height: img.height, avgColor: img.avgColor }
      onAssetAdded(asset)
      pick(asset)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha no envio da imagem.")
    } finally {
      setUploading(false)
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "uploads", label: `Enviadas (${String(assets.length)})` },
    { id: "upload", label: "Enviar imagem" },
    ...(allowStock ? [{ id: "stock" as const, label: "Banco de fotos" }] : []),
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div role="tablist" aria-label="Origem da imagem" className="flex gap-1 rounded-full bg-surface-2 p-1 text-sm">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className="flex-1 rounded-full px-3 py-1.5 text-muted-foreground transition-colors aria-selected:bg-surface aria-selected:text-foreground aria-selected:shadow-xs">
              {t.label}
            </button>
          ))}
        </div>
        {error && tab !== "stock" ? <Alert tone="danger">{error}</Alert> : null}

        {tab === "uploads" ? (
          assets.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma imagem enviada para este site ainda.</p>
          ) : (
            <div className="grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
              {assets.map((a) => (
                <button key={a.assetId} type="button" onClick={() => pick(a)} className="group relative aspect-square overflow-hidden rounded-md border border-border focus-visible:outline-2 focus-visible:outline-primary"
                  style={{ background: a.avgColor ?? "var(--color-surface-2)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- imagem do Storage, já otimizada no envio */}
                  <img src={assetUrl(a.path)} alt="" loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" />
                  <span className="sr-only">Usar imagem enviada de {a.width}×{a.height}</span>
                </button>
              ))}
            </div>
          )
        ) : null}

        {tab === "upload" ? (
          <label
            className={cn("grid cursor-pointer place-items-center gap-2 rounded-xl border-2 border-dashed border-border px-6 py-12 text-center text-sm transition-colors hover:bg-surface-2", uploading && "pointer-events-none opacity-60")}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file) void upload(file)
            }}
          >
            {uploading ? <Spinner /> : <ImageUp aria-hidden className="size-8 text-muted-foreground" />}
            <span className="font-medium">{uploading ? "Otimizando e enviando…" : "Arraste uma imagem ou clique para escolher"}</span>
            <span className="text-xs text-muted-foreground">JPG, PNG ou WebP. Reduzimos para até 2000 px e convertemos para WebP antes de enviar.</span>
            <input type="file" accept={ACCEPT.join(",")} className="sr-only" disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (file) void upload(file)
              }} />
          </label>
        ) : null}

        {tab === "stock" ? (
          <StockSearch
            orgId={orgId}
            kind="photo"
            placeholder="Ex.: padaria artesanal, salão de beleza"
            search={searchStockPhotosAction}
            onPick={async (hit) => {
              const res = await pickStockPhotoAction({ orgId, provider: hit.provider, id: hit.id })
              if (!res.ok) return res.error
              pick(res.data.photo)
              return null
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
