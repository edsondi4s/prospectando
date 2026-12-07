"use client"

import type { AssetImage, SiteSettings } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { useState } from "react"
import { assetUrl } from "@/lib/site-assets"
import { fallbackDescription, siteDisplayName } from "@/lib/site-seo"
import { ImagePicker } from "./image-picker"
import type { EditorApi } from "./use-editor"

type Seo = NonNullable<SiteSettings["seo"]>

function Group({ title, children, description }: { title: string; children: React.ReactNode; description?: string }) {
  return (
    <section className="grid gap-3 border-b border-border px-3 py-4 last:border-b-0">
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

function hostOf(url: string | null): string {
  if (!url) return "seusite.com.br"
  try {
    return new URL(url).host
  } catch {
    return "seusite.com.br"
  }
}

/**
 * Identidade do site nos buscadores e redes: favicon, descrição padrão e
 * imagem de compartilhamento (enviada, por link ou gerada com a marca).
 */
export function SeoIdentityPanel({ editor, orgId, prototypeId, assets, onAssetAdded, siteUrl }: {
  editor: EditorApi
  orgId: string
  prototypeId: string
  assets: AssetImage[]
  onAssetAdded: (asset: AssetImage) => void
  /** Endereço público (só para as prévias). */
  siteUrl: string | null
}) {
  const doc = editor.doc
  const seo = editor.settings.seo ?? {}
  const [picking, setPicking] = useState<"favicon" | "og" | null>(null)
  const setSeo = (patch: Partial<Record<keyof Seo, Seo[keyof Seo] | undefined>>, key?: string) => {
    const next: Record<string, unknown> = { ...seo, ...patch }
    for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === "") Reflect.deleteProperty(next, k)
    editor.apply((d, s) => ({ doc: d, settings: { ...s, seo: next as Seo } }), key)
  }

  const name = siteDisplayName(doc, editor.settings)
  const home = doc.pages.find((p) => p.path === "/") ?? doc.pages[0]
  const description = home?.seo.description || seo.description || fallbackDescription(doc.business)
  const title = home?.seo.title || name
  const { primary, onPrimary, accent } = doc.theme.colors
  const initial = name.trim().charAt(0).toUpperCase()
  const ogSrc = seo.ogImageAsset ? assetUrl(seo.ogImageAsset.path) : (seo.ogImage ?? null)
  const favSrc = seo.favicon ? assetUrl(seo.favicon.path) : null
  const place = [doc.business.city, doc.business.state].filter(Boolean).join(" / ")

  const favicon = (size: string) =>
    favSrc ? (
      // eslint-disable-next-line @next/next/no-img-element -- miniatura do arquivo enviado
      <img src={favSrc} alt="" className={`${size} shrink-0 rounded-sm object-cover`} />
    ) : (
      <span className={`${size} grid shrink-0 place-items-center rounded-sm text-[10px] font-bold`} style={{ background: primary, color: onPrimary }} aria-hidden>
        {initial}
      </span>
    )

  return (
    <div>
      <Group title="Ícone do site (favicon)" description="Aparece na aba do navegador, nos favoritos, no atalho do celular e ao lado do site no Google.">
        <div className="flex items-center gap-3">
          <div className="grid size-16 shrink-0 place-items-center rounded-xl border border-border bg-surface-2">{favicon("size-10")}</div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setPicking("favicon")}>{seo.favicon ? "Trocar" : "Enviar ícone"}</Button>
            {seo.favicon ? <Button type="button" size="sm" variant="ghost" onClick={() => setSeo({ favicon: undefined })}>Usar o gerado</Button> : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Imagem quadrada, de preferência 512×512 (PNG com fundo transparente). Sem ícone enviado, geramos um com a inicial do nome na cor da marca.
        </p>
      </Group>

      <Group title="Descrição do site (meta description)" description="Usada nas páginas sem descrição própria, no Google, nas redes sociais e no atalho do celular.">
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <Label htmlFor="site-desc">Descrição padrão</Label>
            <span className={(seo.description?.length ?? 0) > 160 ? "text-warning" : "text-muted-foreground"}>{seo.description?.length ?? 0} (até 160)</span>
          </div>
          <Textarea id="site-desc" rows={3} maxLength={200} defaultValue={seo.description ?? ""} placeholder={fallbackDescription(doc.business)}
            onChange={(e) => setSeo({ description: e.target.value.trim() || undefined }, "seo:description")} />
          <p className="text-xs text-muted-foreground">Vazio: usamos o texto sugerido acima, montado com nome, categoria e cidade.</p>
        </div>
      </Group>

      <Group title="Imagem de compartilhamento" description="O cartão que aparece ao colar o link no WhatsApp, Instagram, Facebook, LinkedIn e X. Ideal 1200×630.">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => setPicking("og")}>{seo.ogImageAsset ? "Trocar imagem" : "Enviar imagem"}</Button>
          {seo.ogImageAsset ? <Button type="button" size="sm" variant="ghost" onClick={() => setSeo({ ogImageAsset: undefined })}>Remover</Button> : null}
        </div>
        {!seo.ogImageAsset ? (
          <div className="grid gap-1.5">
            <Label htmlFor="og-image" className="text-xs">Ou um link (https)</Label>
            <Input id="og-image" defaultValue={seo.ogImage ?? ""} maxLength={2000} placeholder="https://…"
              onChange={(e) => {
                const v = e.target.value.trim()
                if (!v || /^https:\/\/\S+$/.test(v)) setSeo({ ogImage: v || undefined }, "seo:og")
              }} />
          </div>
        ) : null}
        {!ogSrc ? <p className="text-xs text-muted-foreground">Sem imagem, geramos uma automaticamente com o nome, a cidade e as cores da marca (prévia abaixo).</p> : null}

        <div className="grid gap-1" aria-label="Prévia no WhatsApp e redes sociais">
          <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">Prévia ao compartilhar</span>
          <div className="overflow-hidden rounded-lg border border-border bg-surface-2">
            <div className="relative aspect-[1200/630] w-full overflow-hidden">
              {ogSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- prévia da imagem escolhida
                <img src={ogSrc} alt="" className="absolute inset-0 size-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex flex-col justify-between p-[6.5%]" style={{ background: `linear-gradient(135deg, ${primary} 0%, ${primary} 55%, ${accent} 140%)`, color: onPrimary }}>
                  <div className="flex items-center gap-2">
                    <span className="grid size-7 place-items-center rounded-md text-sm font-bold" style={{ background: onPrimary, color: primary }}>{initial}</span>
                    {place ? <span className="text-[10px] opacity-85">{place}</span> : null}
                  </div>
                  <div className="grid gap-0.5">
                    <span className="text-lg leading-tight font-bold tracking-tight">{name}</span>
                    {doc.business.category ? <span className="text-xs opacity-90">{doc.business.category}</span> : null}
                  </div>
                </div>
              )}
            </div>
            <div className="grid gap-0.5 px-3 py-2">
              <span className="text-2xs text-muted-foreground uppercase">{hostOf(siteUrl)}</span>
              <span className="line-clamp-1 text-sm font-semibold">{title}</span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
            </div>
          </div>
        </div>

        <div className="grid gap-1" aria-label="Prévia no Google">
          <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">Prévia no Google</span>
          <div className="grid gap-0.5 rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-full border border-border bg-surface">{favicon("size-4")}</span>
              <span className="grid leading-tight">
                <span className="text-xs">{name}</span>
                <span className="text-2xs text-muted-foreground">{siteUrl ?? "https://seusite.com.br"}</span>
              </span>
            </div>
            <span className="truncate text-base text-[#1a0dab] dark:text-[#8ab4f8]">{title}</span>
            <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
          </div>
        </div>
      </Group>

      {picking ? (
        <ImagePicker open onOpenChange={(o) => !o && setPicking(null)} orgId={orgId} prototypeId={prototypeId} assets={assets} onAssetAdded={onAssetAdded}
          title={picking === "favicon" ? "Ícone do site" : "Imagem de compartilhamento"}
          description={picking === "favicon"
            ? "Envie uma imagem quadrada (JPG, PNG ou WebP). Ela é otimizada no seu navegador antes do envio."
            : "Envie uma imagem horizontal, de preferência 1200×630. Ela é otimizada no seu navegador antes do envio."}
          allowStock={false} maxSide={picking === "favicon" ? 512 : 1200}
          onPick={(photo) => {
            if (photo.kind !== "asset") return
            const img = { path: photo.path, width: photo.width, height: photo.height }
            if (picking === "favicon") setSeo({ favicon: img })
            else setSeo({ ogImageAsset: img, ogImage: undefined })
            setPicking(null)
          }} />
      ) : null}
    </div>
  )
}
