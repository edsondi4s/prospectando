"use client"

import {
  COLOR_ROLES,
  enforcePaletteContrast,
  FONT_CATALOG,
  FONT_IDS,
  LAYOUT_DEFAULTS,
  LOOK_DEFAULTS,
  MOTION_DEFAULTS,
  paletteContrastIssues,
  SECTION_VARIANTS,
  footerToneOf,
  setFooterTone,
  setLogo,
  updateBusiness,
  updateFooter,
  updateHeader,
  updateTheme,
  type AssetImage,
  type Buttons,
  type ColorRole,
  type FooterTone,
  type FooterVariant,
  type HeaderVariant,
  type FontId,
  type Layout,
  type Look,
  type Motion,
  type Theme,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { useState } from "react"
import { assetUrl } from "@/lib/site-assets"
import { ImagePicker } from "./image-picker"
import { LoaderControls } from "./loader-controls"
import type { EditorApi } from "./use-editor"

const HEADER_LAYOUTS: Record<HeaderVariant, string> = { classic: "Clássico (logo à esquerda, menu à direita)", centered: "Centralizado (logo no centro, menu abaixo)", compact: "Compacto (menu sempre recolhido)", floating: "Flutuante (pílula afastada do topo)", split: "Dividido (links dos dois lados, logo no centro)", minimal: "Minimalista (botão Menu abre tela cheia)", pills: "Pílulas (cada link em uma pílula, sobre a foto)" }
const FOOTER_LAYOUTS: Record<FooterVariant, string> = { columns: "Colunas (marca, navegação e contato)", centered: "Centralizado", compact: "Compacto (uma linha)" }
const FOOTER_TONE_LABELS: Record<FooterTone, string> = { contrast: "Contraste (cor do texto)", soft: "Suave (superfície)", brand: "Cor da marca" }
const LOGO_SIZES = { sm: "Pequeno", md: "Médio", lg: "Grande" } as const

const COLOR_LABELS: Record<ColorRole, string> = {
  background: "Fundo",
  surface: "Superfície",
  text: "Texto",
  mutedText: "Texto secundário",
  primary: "Cor da marca",
  onPrimary: "Texto sobre a marca",
  secondary: "Secundária",
  onSecondary: "Texto sobre a secundária",
  accent: "Destaque",
  border: "Bordas",
}

const LAYOUT_LABELS = {
  header: { light: "Claro", dark: "Escuro", brand: "Cor da marca" },
  cards: { bordered: "Com borda", elevated: "Com sombra", flat: "Sem borda", filled: "Preenchidos na cor da marca" },
  headings: { normal: "Normal", uppercase: "Maiúsculas" },
  rhythm: { alternate: "Alternando fundo e superfície", uniform: "Todas iguais", contrast: "Abertura e chamada na cor da marca" },
} as const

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

function Select<T extends string>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((k) => <option key={k} value={k}>{options[k]}</option>)}
      </NativeSelect>
    </div>
  )
}

/** Cor com seletor nativo e campo hexadecimal (aplica só valores válidos). */
function ColorInput({ role, value, onChange }: { role: ColorRole; value: string; onChange: (hex: string) => void }) {
  // Texto em edição (pode estar incompleto); fora da edição mostra a cor atual.
  const [text, setText] = useState<string | null>(null)
  return (
    <div className="flex items-center gap-2">
      <input type="color" aria-label={`${COLOR_LABELS[role]} (seletor)`} value={value} onChange={(e) => onChange(e.target.value)}
        className="size-8 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5" />
      <div className="grid min-w-0 flex-1">
        <Label htmlFor={`color-${role}`} className="truncate text-xs">{COLOR_LABELS[role]}</Label>
        <Input id={`color-${role}`} value={text ?? value} maxLength={7} className="h-7 font-mono text-xs"
          onBlur={() => setText(null)}
          onChange={(e) => {
            setText(e.target.value)
            if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value.toLowerCase())
          }} />
      </div>
    </div>
  )
}

const MOTION_LABELS: { [K in keyof Motion]: Record<Motion[K], string> } = {
  entrance: { subtle: "Subida suave", fade: "Surgir", rise: "Subida longa", zoom: "Zoom", blur: "Desfoque", slide: "Pela lateral", none: "Sem animação" },
  speed: { fast: "Rápida", normal: "Média", slow: "Lenta" },
  hover: { none: "Sem efeito", lift: "Cards sobem", zoom: "Zoom nas fotos", glow: "Brilho na cor da marca" },
  hero: { none: "Parada", "ken-burns": "Zoom lento", parallax: "Parallax ao rolar" },
}
const BUTTON_LABELS: { [K in keyof Buttons]: Record<Buttons[K], string> } = {
  shape: { square: "Retos", rounded: "Cantos arredondados", pill: "Pílula" },
  fill: { solid: "Preenchidos", outline: "Só contorno" },
  text: { normal: "Normal", uppercase: "Maiúsculas" },
}

const LOOK_LABELS: { [K in keyof Look]-?: Record<NonNullable<Look[K]>, string> } = {
  eyebrow: { line: "Com traço", none: "Sem marcador", pill: "Etiqueta", dot: "Ponto", slash: "Barras //", bar: "Barra vertical" },
  cards: { theme: "Do layout", glass: "Vidro fosco", outline: "Só contorno", brutal: "Brutalista (sombra dura)", soft: "Suave (sombra ampla)", gradient: "Borda em degradê", neon: "Neon ao passar o mouse" },
  buttons: { classic: "Clássico (com seta)", plain: "Sem seta", "arrow-circle": "Seta em círculo", glow: "Com brilho", brutal: "Brutalista", underline: "Link sublinhado", shine: "Reflexo ao passar o mouse" },
  titles: { normal: "Normais", gradient: "Degradê da marca", tight: "Compactos" },
  background: { plain: "Liso", grain: "Granulado", grid: "Grade", dots: "Pontos", glow: "Brilho na abertura" },
  scroll: { none: "Nenhum", zoom: "Zoom nas fotos", parallax: "Parallax nas fotos", reveal: "Revelar blocos", tilt: "Inclinar cards" },
  progress: { none: "Sem barra", bar: "Barra de leitura no topo" },
  glass: { none: "Sem efeito", liquid: "Liquid glass" },
  media: { theme: "Do tema", arch: "Em arco" },
}

export function ThemePanel({ editor }: { editor: EditorApi }) {
  const theme = editor.doc.theme
  const layout: Layout = theme.layout ?? LAYOUT_DEFAULTS
  const set = (patch: Partial<Theme>, key?: string) => editor.apply((d) => updateTheme(d, { ...d.theme, ...patch }), key)
  const setLayout = (patch: Partial<Layout>) => set({ layout: { ...layout, ...patch } })
  const motion: Motion = theme.motion ?? MOTION_DEFAULTS
  const setMotion = (patch: Partial<Motion>) => set({ motion: { ...motion, ...patch } })
  const buttons: Buttons = theme.buttons ?? { shape: theme.radius === "full" ? "pill" : theme.radius === "none" ? "square" : "rounded", fill: "solid", text: "normal" }
  const setButtons = (patch: Partial<Buttons>) => set({ buttons: { ...buttons, ...patch } })
  const look: Look = theme.look ?? LOOK_DEFAULTS
  const setLook = (patch: Partial<Look>) => set({ look: { ...look, ...patch } })
  const issues = paletteContrastIssues(theme.colors)
  const fonts = Object.fromEntries(FONT_IDS.map((id) => [id, `${FONT_CATALOG[id].label} (${FONT_CATALOG[id].category === "serif" ? "serifada" : FONT_CATALOG[id].category === "display" ? "display" : "sem serifa"})`])) as Record<FontId, string>

  return (
    <div>
      <Group title="Cores" description="Os componentes usam papéis de cor; trocar aqui atualiza o site inteiro.">
        <div className="grid grid-cols-1 gap-2.5">
          {COLOR_ROLES.map((role) => (
            <ColorInput key={role} role={role} value={theme.colors[role]}
              onChange={(hex) => set({ colors: { ...theme.colors, [role]: hex } }, `color:${role}`)} />
          ))}
        </div>
        {issues.length > 0 ? (
          <Alert tone="warning">
            <div className="grid gap-2">
              <p>Contraste insuficiente (acessibilidade):</p>
              <ul className="list-disc pl-4 text-xs">
                {issues.map((i) => <li key={i.pair.join("-")}>{COLOR_LABELS[i.pair[0]]} sobre {COLOR_LABELS[i.pair[1]].toLowerCase()}: {i.ratio.toFixed(2)} (mínimo {i.min})</li>)}
              </ul>
              <Button size="sm" variant="secondary" className="w-fit" onClick={() => set({ colors: enforcePaletteContrast(theme.colors) })}>Corrigir contraste</Button>
            </div>
          </Alert>
        ) : null}
      </Group>

      <Group title="Fontes">
        <Select id="font-heading" label="Títulos" value={theme.typography.heading} options={fonts} onChange={(heading) => set({ typography: { ...theme.typography, heading } })} />
        <Select id="font-body" label="Textos" value={theme.typography.body} options={fonts} onChange={(body) => set({ typography: { ...theme.typography, body } })} />
        <Select id="font-scale" label="Tamanho dos títulos" value={theme.typography.scale} options={{ compact: "Compacto", normal: "Normal", large: "Grande" }}
          onChange={(scale) => set({ typography: { ...theme.typography, scale } })} />
      </Group>

      <Group title="Estilo">
        <div className="grid grid-cols-2 gap-3">
          <Select id="radius" label="Cantos" value={theme.radius} options={{ none: "Retos", sm: "Suaves", md: "Médios", lg: "Arredondados", full: "Pílula" }} onChange={(radius) => set({ radius })} />
          <Select id="spacing" label="Respiro" value={theme.spacing} options={{ compact: "Compacto", normal: "Normal", relaxed: "Amplo" }} onChange={(spacing) => set({ spacing })} />
          <Select id="shadows" label="Sombras" value={theme.shadows} options={{ none: "Sem sombra", soft: "Suaves", strong: "Marcadas" }} onChange={(shadows) => set({ shadows })} />
          <Select id="headings" label="Títulos" value={layout.headings} options={LAYOUT_LABELS.headings} onChange={(headings) => setLayout({ headings })} />
        </div>
        <Select id="header" label="Cabeçalho" value={layout.header} options={LAYOUT_LABELS.header} onChange={(header) => setLayout({ header })} />
        <Select id="cards" label="Cards" value={layout.cards} options={LAYOUT_LABELS.cards} onChange={(cards) => setLayout({ cards })} />
        <Select id="rhythm" label="Fundos das seções" value={layout.rhythm} options={LAYOUT_LABELS.rhythm} onChange={(rhythm) => setLayout({ rhythm })} />
        <p className="text-xs text-muted-foreground">
          Cada seção tem o próprio modelo (escolha na seção). Padrão de novas seções: abertura “{SECTION_VARIANTS.hero.find((v) => v.id === layout.hero)?.label}”, sobre “
          {SECTION_VARIANTS.about.find((v) => v.id === layout.about)?.label}”, serviços “{SECTION_VARIANTS.services.find((v) => v.id === layout.features)?.label}”.
        </p>
      </Group>

      <Group title="Animações e botões" description="Valem para o site inteiro. Quem pede menos movimento no aparelho vê o site sem animações.">
        <div className="grid grid-cols-2 gap-3">
          <Select id="motion-entrance" label="Entrada ao rolar" value={motion.entrance} options={MOTION_LABELS.entrance} onChange={(entrance) => setMotion({ entrance })} />
          <Select id="motion-speed" label="Velocidade" value={motion.speed} options={MOTION_LABELS.speed} onChange={(speed) => setMotion({ speed })} />
          <Select id="motion-hover" label="Ao passar o mouse" value={motion.hover} options={MOTION_LABELS.hover} onChange={(hover) => setMotion({ hover })} />
          <Select id="motion-hero" label="Foto da abertura" value={motion.hero} options={MOTION_LABELS.hero} onChange={(hero) => setMotion({ hero })} />
          <Select id="btn-shape" label="Botões" value={buttons.shape} options={BUTTON_LABELS.shape} onChange={(shape) => setButtons({ shape })} />
          <Select id="btn-fill" label="Preenchimento" value={buttons.fill} options={BUTTON_LABELS.fill} onChange={(fill) => setButtons({ fill })} />
          <Select id="btn-text" label="Texto dos botões" value={buttons.text} options={BUTTON_LABELS.text} onChange={(text) => setButtons({ text })} />
        </div>
      </Group>

      <Group title="Estilo visual" description="Muda a cara dos elementos no site inteiro, sem mudar o conteúdo. Carrossel, cards empilhados, título fixo e faixa animada são modelos das seções.">
        <div className="grid grid-cols-2 gap-3">
          <Select id="look-eyebrow" label="Rótulo acima dos títulos" value={look.eyebrow} options={LOOK_LABELS.eyebrow} onChange={(eyebrow) => setLook({ eyebrow })} />
          <Select id="look-cards" label="Cards" value={look.cards} options={LOOK_LABELS.cards} onChange={(cards) => setLook({ cards })} />
          <Select id="look-buttons" label="Estilo dos botões" value={look.buttons} options={LOOK_LABELS.buttons} onChange={(buttons) => setLook({ buttons })} />
          <Select id="look-titles" label="Títulos" value={look.titles} options={LOOK_LABELS.titles} onChange={(titles) => setLook({ titles })} />
          <Select id="look-background" label="Textura de fundo" value={look.background} options={LOOK_LABELS.background} onChange={(background) => setLook({ background })} />
          <Select id="look-scroll" label="Efeito ao rolar" value={look.scroll} options={LOOK_LABELS.scroll} onChange={(scroll) => setLook({ scroll })} />
          <Select id="look-progress" label="Progresso" value={look.progress} options={LOOK_LABELS.progress} onChange={(progress) => setLook({ progress })} />
          <Select id="look-glass" label="Vidro" value={look.glass ?? "none"} options={LOOK_LABELS.glass} onChange={(glass) => setLook({ glass })} />
          <Select id="look-media" label="Fotos ao lado do texto" value={look.media ?? "theme"} options={LOOK_LABELS.media} onChange={(media) => setLook({ media })} />
        </div>
        {look.glass === "liquid" ? (
          <p className="text-xs text-muted-foreground">
            Liquid glass vale para o menu, o menu do celular, cards “Vidro fosco”, rótulos “Etiqueta” e botões transparentes sobre fotos. A refração aparece no Chrome e no Edge; nos outros navegadores fica o vidro com reflexo.
          </p>
        ) : null}
      </Group>

      <LoaderControls editor={editor} />
    </div>
  )
}

/** Dados do negócio, cabeçalho e rodapé. */
export function SitePanel({ editor, orgId, prototypeId, assets, onAssetAdded, part = "all" }: {
  editor: EditorApi
  /** "business": só dados do negócio (configurações do site); "logo": só o logotipo (editor visual). */
  part?: "all" | "business" | "logo"
  orgId: string
  prototypeId: string
  assets: AssetImage[]
  onAssetAdded: (asset: AssetImage) => void
}) {
  const doc = editor.doc
  const [pickingLogo, setPickingLogo] = useState(false)
  const b = doc.business
  const header = doc.globals.header.type === "header" ? doc.globals.header.props : null
  const footer = doc.globals.footer.type === "footer" ? doc.globals.footer.props : null
  const field = (key: keyof typeof b, label: string, max: number, hint?: string) => (
    <div className="grid gap-1.5" key={key}>
      <Label htmlFor={`biz-${key}`} className="text-xs">{label}</Label>
      <Input id={`biz-${key}`} defaultValue={b[key] ?? ""} maxLength={max}
        onBlur={(e) => {
          const value = e.target.value.trim()
          if (key === "name" && !value) return
          if ((b[key] ?? "") === value) return
          const next = { ...b, [key]: value || undefined }
          if (!value) Reflect.deleteProperty(next, key)
          editor.apply((d) => updateBusiness(d, next))
        }} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
  return (
    <div>
      {part !== "logo" ? <Group title="Dados do negócio" description="Usados nos botões de contato, WhatsApp, rodapé e dados estruturados (SEO local). Aplicados ao sair do campo.">
        {field("name", "Nome", 120)}
        {field("category", "Categoria", 120)}
        {field("phone", "Telefone / WhatsApp", 40, "Com DDD. Sem telefone, os botões levam ao contato.")}
        {field("email", "E-mail", 254)}
        {field("address", "Endereço", 400)}
        <div className="grid grid-cols-[1fr_80px] gap-2">
          {field("city", "Cidade", 120)}
          {field("state", "UF", 80)}
        </div>
      </Group> : null}
      {header && part !== "business" ? (
        <Group title="Logotipo" description="Aparece no menu e, se quiser, no rodapé.">
          <div className="grid gap-2">
            <Label className="text-xs">Logotipo</Label>
            <div className="flex items-center gap-3">
              <div className="grid h-14 w-28 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface-2 p-1.5">
                {header.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura do arquivo enviado
                  <img src={assetUrl(header.logo.path)} alt="Logotipo atual" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-[11px] text-muted-foreground">Sem logotipo</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setPickingLogo(true)}>{header.logo ? "Trocar" : "Enviar logotipo"}</Button>
                {header.logo ? <Button type="button" size="sm" variant="ghost" onClick={() => editor.apply((d) => setLogo(d, null))}>Remover</Button> : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">PNG ou WebP com fundo transparente fica melhor. Sem logotipo, aparece a inicial do nome.</p>
          </div>
          {header.logo ? (
            <>
              <Select id="hdr-logo-size" label="Tamanho do logotipo" value={header.logoSize ?? "md"} options={LOGO_SIZES}
                onChange={(v) => editor.apply((d) => updateHeader(d, { ...header, logoSize: v }))} />
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Mostrar o nome ao lado do logotipo</span>
                <Switch checked={header.showBrand !== false} onCheckedChange={(v) => editor.apply((d) => updateHeader(d, { ...header, showBrand: v }))} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Logotipo também no rodapé</span>
                <Switch checked={Boolean(footer?.logo)} onCheckedChange={(v) => header.logo && editor.apply((d) => setLogo(d, header.logo ?? null, v))} />
              </label>
            </>
          ) : null}
          <p className="text-xs text-muted-foreground">Estilo do menu, cor e texto do botão ficam na aba Seções, em “Menu”.</p>
        </Group>
      ) : null}
      {pickingLogo ? (
        <ImagePicker open onOpenChange={(o) => !o && setPickingLogo(false)} orgId={orgId} prototypeId={prototypeId} assets={assets} onAssetAdded={onAssetAdded}
          title="Logotipo" description="Envie o logotipo do negócio (JPG, PNG ou WebP). A imagem é otimizada no seu navegador antes do envio."
          allowStock={false} maxSide={800}
          onPick={(photo) => photo.kind === "asset" && editor.apply((d) => setLogo(d, photo, Boolean(d.globals.footer.type === "footer" && (d.globals.footer.props.logo || !header?.logo))))} />
      ) : null}
    </div>
  )
}

/** Estilo do menu (cabeçalho): disposição, cor, nome e botão. Fica na aba Seções. */
export function MenuStyleControls({ editor }: { editor: EditorApi }) {
  const doc = editor.doc
  const layout = doc.theme.layout ?? LAYOUT_DEFAULTS
  const header = doc.globals.header.type === "header" ? doc.globals.header.props : null
  if (!header) return null
  return (
    <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="hdr-brand" className="text-xs">Nome exibido</Label>
            <Input id="hdr-brand" defaultValue={header.brand} maxLength={80}
              onChange={(e) => e.target.value.trim() && editor.apply((d) => updateHeader(d, { ...header, brand: e.target.value }), "header:brand")} />
          </div>
          <Select id="hdr-variant" label="Disposição" value={header.variant ?? "classic"} options={HEADER_LAYOUTS}
            onChange={(v) => editor.apply((d) => updateHeader(d, { ...header, variant: v }))} />
          <Select id="hdr-tone" label="Cor do cabeçalho" value={layout.header} options={LAYOUT_LABELS.header}
            onChange={(v) => editor.apply((d) => updateTheme(d, { ...d.theme, layout: { ...(d.theme.layout ?? LAYOUT_DEFAULTS), header: v } }))} />
          {header.cta ? (
            <div className="grid gap-1.5">
              <Label htmlFor="hdr-cta" className="text-xs">Texto do botão</Label>
              <Input id="hdr-cta" defaultValue={header.cta.label} maxLength={60}
                onChange={(e) => header.cta && e.target.value.trim() && editor.apply((d) => updateHeader(d, { ...header, cta: { label: e.target.value, href: header.cta?.href ?? "#contato" } }), "header:cta")} />
            </div>
          ) : null}
      <p className="text-xs text-muted-foreground">Os links do menu acompanham as páginas do site (aba Páginas e SEO). Logotipo na aba Negócio.</p>
    </div>
  )
}

/** Estilo e textos do rodapé. Fica na aba Seções. */
export function FooterStyleControls({ editor }: { editor: EditorApi }) {
  const doc = editor.doc
  const footer = doc.globals.footer.type === "footer" ? doc.globals.footer.props : null
  if (!footer) return null
  return (
    <div className="grid gap-3">
          <Select id="ftr-variant" label="Disposição" value={footer.variant ?? "columns"} options={FOOTER_LAYOUTS}
            onChange={(v) => editor.apply((d) => updateFooter(d, { ...footer, variant: v }))} />
          <Select id="ftr-tone" label="Cor do rodapé" value={footerToneOf(doc.globals.footer.style?.base)} options={FOOTER_TONE_LABELS}
            onChange={(v) => editor.apply((d) => setFooterTone(d, v))} />
          <div className="grid gap-1.5">
            <Label htmlFor="ftr-tag" className="text-xs">Frase do rodapé</Label>
            <Textarea id="ftr-tag" rows={2} defaultValue={footer.tagline ?? ""} maxLength={200}
              onChange={(e) => editor.apply((d) => updateFooter(d, { ...footer, tagline: e.target.value }), "footer:tagline")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ftr-legal" className="text-xs">Texto legal</Label>
            <Input id="ftr-legal" defaultValue={footer.legal} maxLength={200}
              onChange={(e) => editor.apply((d) => updateFooter(d, { ...footer, legal: e.target.value }), "footer:legal")} />
          </div>
        </div>
  )
}
