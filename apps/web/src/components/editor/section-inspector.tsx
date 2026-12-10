"use client"

import {
  composeContextFor,
  editableElements,
  recomposeSection,
  SECTION_LABELS,
  SECTION_VARIANTS,
  sectionSource,
  setSectionMediaExtra,
  setSectionPhoto,
  STOCK_PROVIDER_LABEL,
  updateLegacySectionStyle,
  updateNodeProps,
  fillHeroSlides,
  updateSection,
  walk,
  youtubeThumbUrl,
  type AssetImage,
  type Photo,
  type SectionContent,
  type SectionOptions,
  type SectionSource,
  type SiteDocument,
  type SiteNode,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { Check, ImageIcon, Monitor, Smartphone, Video, X } from "lucide-react"
import { useMemo, useState } from "react"
import { stockSrc } from "@/lib/site-assets"
import { ContentForm } from "./content-form"
import { ImagePicker, photoThumbUrl } from "./image-picker"
import { VideoPicker } from "./video-picker"
import type { EditorApi } from "./use-editor"
import { SectionThumb } from "./variant-preview"

/** Modelos que não exibem a foto da seção (a descrição continua guardada). */
const NO_IMAGE: Record<string, readonly string[]> = { hero: ["banner", "minimal"], about: ["text-only", "highlights", "editorial"], cta: ["card", "minimal"] }
/** Modelos com foto de fundo: sem foto, o fundo usa as cores da marca. */
const BACKDROP: Record<string, readonly string[]> = { hero: ["immersive", "background-center", "video", "overlap", "showcase", "slider"], about: ["background", "overlap"], cta: ["background"] }
/** Modelos de abertura que tocam o vídeo de fundo. */
const VIDEO_VARIANTS: readonly string[] = ["video", "immersive"]

interface Common {
  editor: EditorApi
  pageId: string
  section: SiteNode
  index: number
  orgId: string
  prototypeId: string
  assets: AssetImage[]
  onAssetAdded: (asset: AssetImage) => void
  onClose: () => void
}

function Group({ title, children, description }: { title: string; children: React.ReactNode; description?: string }) {
  return (
    <section className="grid gap-3 border-b border-border px-4 py-4 last:border-b-0">
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function SectionInspector(props: Common) {
  const src = sectionSource(props.section)
  const label = src ? SECTION_LABELS[src.kind] : props.section.type === "section" && props.section.props.label ? props.section.props.label : "Seção"
  return (
    <div className="grid content-start">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Seção {props.index + 1}</p>
          <h2 className="truncate font-semibold">{label}</h2>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Fechar painel da seção" onClick={props.onClose}><X /></Button>
      </div>
      {src ? <SourceInspector {...props} src={src} /> : <LegacyInspector {...props} />}
    </div>
  )
}

function SourceInspector({ editor, pageId, section, index, orgId, prototypeId, assets, onAssetAdded, src }: Common & { src: SectionSource }) {
  const doc = editor.doc
  const variants = SECTION_VARIANTS[src.kind]
  const previews = useMemo(() => {
    const ctx = composeContextFor(doc)
    return variants.map((v) => {
      try {
        return { ...v, node: recomposeSection(section, ctx, index === 0, { variant: v.id }) }
      } catch {
        return { ...v, node: null }
      }
    })
  }, [doc, section, index, variants])

  return (
    <>
      <Group title="Modelo" description="Escolha o layout. O conteúdo e as fotos são mantidos.">
        <div className="grid grid-cols-2 gap-2">
          {previews.map((v) => {
            const active = v.id === src.variant
            return (
              <button key={v.id} type="button" aria-pressed={active} title={v.description}
                onClick={() =>
                  editor.apply((d) => {
                    const next = updateSection(d, pageId, section.id, { variant: v.id })
                    return v.id === "slider" ? fillHeroSlides(next, pageId, section.id) : next
                  })
                }
                className={cn("grid gap-1.5 rounded-lg border p-1.5 text-left transition-colors hover:border-primary/60", active ? "border-primary ring-2 ring-primary/25" : "border-border")}>
                {v.node ? <SectionThumb theme={doc.theme} node={v.node} height={96} /> : <div className="h-24 rounded-md bg-surface-2" />}
                <span className="flex items-center gap-1 px-0.5 text-xs font-medium">
                  {active ? <Check aria-hidden className="size-3.5 text-primary-text" /> : null}
                  {v.label}
                </span>
              </button>
            )
          })}
        </div>
      </Group>

      <Group title="Conteúdo">
        <ContentForm key={section.id} kind={src.kind} initial={src.content}
          onValid={(content, field) => editor.apply((d) => updateSection(d, pageId, section.id, { content }), `content:${section.id}:${field}`)} />
      </Group>

      <ImagesGroup editor={editor} pageId={pageId} section={section} src={src} orgId={orgId} prototypeId={prototypeId} assets={assets} onAssetAdded={onAssetAdded} />

      <OptionsGroup options={src.options ?? {}} kind={src.kind}
        onChange={(options) => editor.apply((d) => updateSection(d, pageId, section.id, { options }))} />
    </>
  )
}

export function imageSlots(src: SectionSource): { slot: string; label: string }[] {
  if (src.kind === "hero" || src.kind === "about") {
    const c = src.content as SectionContent<"hero" | "about">
    const main = { slot: c.imageDescription, label: "Foto principal" }
    if (src.kind !== "hero" || src.variant !== "slider") return [main]
    const slides = (c as SectionContent<"hero">).slides ?? []
    return [main, ...slides.map((slot, i) => ({ slot, label: `Foto do carrossel ${String(i + 2)}` }))]
  }
  if (src.kind === "gallery") {
    return (src.content as SectionContent<"gallery">).images.map((img, i) => ({ slot: img.description, label: `Foto ${String(i + 1)}` }))
  }
  if (src.kind === "catalog") {
    return (src.content as SectionContent<"catalog">).items.map((item) => ({ slot: item.imageDescription, label: item.name }))
  }
  return []
}

function PhotoSlot({ photo, label, onChange, onRemove }: { photo: Photo | undefined; label: string; onChange: () => void; onRemove?: (() => void) | undefined }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface-2" style={photo?.avgColor ? { background: photo.avgColor } : undefined}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- miniatura de foto já otimizada
          <img src={photoThumbUrl(photo)} alt="" className="size-full object-cover" />
        ) : (
          <ImageIcon aria-hidden className="size-5 text-muted-foreground" />
        )}
      </div>
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{photo ? (photo.kind === "asset" ? "Imagem enviada" : `${STOCK_PROVIDER_LABEL[photo.provider]} · ${photo.credit.name}`) : "Espaço reservado"}</span>
        <span className="flex gap-1">
          <Button size="sm" variant="secondary" onClick={onChange}>{photo ? "Trocar" : "Escolher foto"}</Button>
          {photo && onRemove ? <Button size="sm" variant="ghost" onClick={onRemove}>Remover</Button> : null}
        </span>
      </div>
    </div>
  )
}

function ImagesGroup({ editor, pageId, section, src, orgId, prototypeId, assets, onAssetAdded }: Pick<Common, "editor" | "pageId" | "section" | "orgId" | "prototypeId" | "assets" | "onAssetAdded"> & { src: SectionSource }) {
  const [picking, setPicking] = useState<{ slot: string; label: string; cta?: boolean } | null>(null)
  const [pickingVideo, setPickingVideo] = useState(false)
  const slots = imageSlots(src)
  const hidden = NO_IMAGE[src.kind]?.includes(src.variant) ?? false
  const backdrop = BACKDROP[src.kind]?.includes(src.variant) ?? false
  const ctaImage = src.kind === "cta" ? src.media?.ctaImage : undefined
  const heroVideo = src.kind === "hero" ? src.media?.heroVideo : undefined
  const showsVideo = src.kind === "hero" && VIDEO_VARIANTS.includes(src.variant)
  if (slots.length === 0 && src.kind !== "cta") return null
  const description = hidden
    ? "Este modelo não exibe foto; a escolhida volta ao trocar de modelo."
    : backdrop
      ? "Foto de fundo deste modelo. Sem foto, o fundo usa as cores da marca."
      : "A descrição de cada foto é editada em Conteúdo."

  return (
    <Group title="Imagens" description={description}>
      {slots.map((s) => (
        <PhotoSlot key={s.slot} photo={src.media?.images[s.slot]} label={s.label}
          onChange={() => setPicking(s)}
          onRemove={() => editor.apply((d) => setSectionPhoto(d, pageId, section.id, s.slot, null))} />
      ))}
      {src.kind === "cta" && !hidden ? (
        <PhotoSlot photo={ctaImage} label={backdrop ? "Foto de fundo" : "Foto de fundo (opcional)"} onChange={() => setPicking({ slot: "cta", label: "Foto de fundo", cta: true })}
          onRemove={() => editor.apply((d) => setSectionMediaExtra(d, pageId, section.id, { ctaImage: null }))} />
      ) : null}
      {showsVideo || heroVideo ? (
        <div className="flex items-center gap-3">
          <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface-2">
            {heroVideo ? (
              // eslint-disable-next-line @next/next/no-img-element -- capa do vídeo (miniatura do YouTube ou CDN do banco)
              <img src={heroVideo.provider === "youtube" ? youtubeThumbUrl(heroVideo.id) : stockSrc(heroVideo.poster.url, 200)} alt="" className="size-full object-cover" />
            ) : (
              <Video aria-hidden className="size-5 text-muted-foreground" />
            )}
          </div>
          <div className="grid min-w-0 flex-1 gap-1">
            <span className="truncate text-sm font-medium">Vídeo de fundo</span>
            <span className="text-xs text-muted-foreground">
              {heroVideo ? `${heroVideo.provider === "youtube" ? "YouTube" : `${STOCK_PROVIDER_LABEL[heroVideo.provider]} · ${heroVideo.credit.name}`}${showsVideo ? "" : " · não exibido neste modelo"}` : "Sem vídeo: aparece a foto (ou as cores da marca)"}
            </span>
            <span className="flex gap-1">
              {showsVideo ? <Button size="sm" variant="secondary" onClick={() => setPickingVideo(true)}>{heroVideo ? "Trocar" : "Colar link do YouTube"}</Button> : null}
              {heroVideo ? <Button size="sm" variant="ghost" onClick={() => editor.apply((d) => setSectionMediaExtra(d, pageId, section.id, { heroVideo: null }))}>Remover</Button> : null}
            </span>
          </div>
        </div>
      ) : null}
      {pickingVideo ? (
        <VideoPicker open onOpenChange={setPickingVideo} initial={heroVideo?.provider === "youtube" ? heroVideo : undefined}
          onPick={(video) => editor.apply((d) => setSectionMediaExtra(d, pageId, section.id, { heroVideo: video }))} />
      ) : null}
      {picking ? (
        <ImagePicker open onOpenChange={(o) => !o && setPicking(null)} orgId={orgId} prototypeId={prototypeId} assets={assets} onAssetAdded={onAssetAdded}
          title={`Escolher ${picking.label.toLowerCase()}`}
          onPick={(photo) => editor.apply((d) => (picking.cta ? setSectionMediaExtra(d, pageId, section.id, { ctaImage: photo }) : setSectionPhoto(d, pageId, section.id, picking.slot, photo)))} />
      ) : null}
    </Group>
  )
}

function OptionsGroup({ options, kind, onChange }: { options: SectionOptions; kind?: string | undefined; onChange: (o: SectionOptions) => void }) {
  const set = (patch: Partial<SectionOptions>) => {
    const next: SectionOptions = { ...options, ...patch }
    for (const k of Object.keys(next) as (keyof SectionOptions)[]) if (next[k] === undefined || next[k] === false) Reflect.deleteProperty(next, k)
    onChange(next)
  }
  return (
    <Group title="Ajustes e responsividade">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="opt-bg" className="text-xs">Fundo</Label>
          <NativeSelect id="opt-bg" value={options.background ?? ""} disabled={kind === "cta"}
            onChange={(e) => set({ background: (e.target.value || undefined) as SectionOptions["background"] })}>
            <option value="">Automático</option>
            <option value="background">Fundo do site</option>
            <option value="surface">Superfície</option>
            <option value="primary">Cor da marca</option>
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="opt-sp" className="text-xs">Respiro</Label>
          <NativeSelect id="opt-sp" value={options.spacing ?? ""} onChange={(e) => set({ spacing: (e.target.value || undefined) as SectionOptions["spacing"] })}>
            <option value="">Do tema</option>
            <option value="compact">Compacto</option>
            <option value="normal">Normal</option>
            <option value="relaxed">Amplo</option>
          </NativeSelect>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="opt-hm" className="flex items-center gap-2 font-normal"><Smartphone aria-hidden className="size-4" /> Ocultar no celular e tablet</Label>
        <Switch id="opt-hm" checked={Boolean(options.hideOnMobile)} onCheckedChange={(v) => set({ hideOnMobile: v, ...(v ? { hideOnDesktop: false } : {}) })} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="opt-hd" className="flex items-center gap-2 font-normal"><Monitor aria-hidden className="size-4" /> Ocultar no computador</Label>
        <Switch id="opt-hd" checked={Boolean(options.hideOnDesktop)} onCheckedChange={(v) => set({ hideOnDesktop: v, ...(v ? { hideOnMobile: false } : {}) })} />
      </div>
    </Group>
  )
}

/** Seções antigas (sem origem): edição elemento a elemento. */
function LegacyInspector({ editor, pageId, section, orgId, prototypeId, assets, onAssetAdded }: Common) {
  const elements = editableElements(section)
  const [picking, setPicking] = useState<string | null>(null)
  const find = (id: string): SiteNode | null => {
    let found: SiteNode | null = null
    walk(section, (n) => {
      if (n.id === id) found = n
    })
    return found
  }
  const style = section.style
  const options: SectionOptions = {
    ...(style?.base.background && style.base.background !== "transparent" && ["background", "surface", "primary"].includes(style.base.background)
      ? { background: style.base.background as SectionOptions["background"] }
      : {}),
    ...(style?.base.hidden ? { hideOnMobile: true } : {}),
    ...(style?.lg?.hidden ? { hideOnDesktop: true } : {}),
  }
  const update = (doc: SiteDocument, node: SiteNode, props: unknown) => updateNodeProps(doc, node.id, node.type, props as never)

  return (
    <>
      <Alert tone="info" className="mx-4 mt-4">Seção criada antes do editor: edite os textos e imagens abaixo. Para trocar o modelo, adicione uma seção nova e remova esta.</Alert>
      <Group title="Elementos">
        {elements.map((el, i) => {
          const node = find(el.nodeId)
          if (!node) return null
          const id = `legacy-${el.nodeId}`
          const key = `legacy:${el.nodeId}`
          switch (node.type) {
            case "heading":
              return (
                <div key={el.nodeId} className="grid gap-1.5">
                  <Label htmlFor={id} className="text-xs">{el.label}</Label>
                  <Input id={id} defaultValue={node.props.text} maxLength={200}
                    onChange={(e) => e.target.value.trim() && editor.apply((d) => update(d, node, { ...node.props, text: e.target.value }), key)} />
                </div>
              )
            case "text":
              return (
                <div key={el.nodeId} className="grid gap-1.5">
                  <Label htmlFor={id} className="text-xs">{el.label}</Label>
                  <Textarea id={id} rows={3} defaultValue={node.props.content.map((r) => r.text).join("")}
                    onChange={(e) => e.target.value.trim() && editor.apply((d) => update(d, node, { ...node.props, content: [{ text: e.target.value }] }), key)} />
                </div>
              )
            case "button":
              return (
                <div key={el.nodeId} className="grid gap-1.5">
                  <Label htmlFor={id} className="text-xs">{el.label} {i + 1}</Label>
                  <Input id={id} defaultValue={node.props.label} maxLength={60}
                    onChange={(e) => e.target.value.trim() && editor.apply((d) => update(d, node, { ...node.props, label: e.target.value }), key)} />
                </div>
              )
            case "list":
              return (
                <div key={el.nodeId} className="grid gap-1.5">
                  <Label htmlFor={id} className="text-xs">{el.label} (um item por linha)</Label>
                  <Textarea id={id} rows={4} defaultValue={node.props.items.join("\n")}
                    onChange={(e) => {
                      const items = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 20)
                      if (items.length > 0) editor.apply((d) => update(d, node, { ...node.props, items }), key)
                    }} />
                </div>
              )
            case "image":
              return (
                <div key={el.nodeId} className="grid gap-1.5">
                  <Label htmlFor={id} className="text-xs">Texto alternativo da imagem</Label>
                  <Input id={id} defaultValue={node.props.alt} maxLength={200}
                    onChange={(e) => editor.apply((d) => update(d, node, { ...node.props, alt: e.target.value }), key)} />
                  <Button size="sm" variant="secondary" className="w-fit" onClick={() => setPicking(node.id)}>Trocar imagem</Button>
                </div>
              )
            default:
              return null
          }
        })}
      </Group>
      <OptionsGroup options={options} onChange={(o) => editor.apply((d) => updateLegacySectionStyle(d, pageId, section.id, o))} />
      {picking ? (
        <ImagePicker open onOpenChange={(o) => !o && setPicking(null)} orgId={orgId} prototypeId={prototypeId} assets={assets} onAssetAdded={onAssetAdded} title="Trocar imagem"
          onPick={(photo) => {
            const node = find(picking)
            if (node?.type === "image") editor.apply((d) => update(d, node, { ...node.props, source: photo }))
          }} />
      ) : null}
    </>
  )
}
