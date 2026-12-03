"use client"

import {
  COLOR_ROLES,
  enforcePaletteContrast,
  FONT_CATALOG,
  FONT_IDS,
  LAYOUT_DEFAULTS,
  paletteContrastIssues,
  SECTION_VARIANTS,
  updateBusiness,
  updateFooter,
  updateHeader,
  updateTheme,
  type ColorRole,
  type FontId,
  type Layout,
  type Theme,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { useState } from "react"
import type { EditorApi } from "./use-editor"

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

export function ThemePanel({ editor }: { editor: EditorApi }) {
  const theme = editor.doc.theme
  const layout: Layout = theme.layout ?? LAYOUT_DEFAULTS
  const set = (patch: Partial<Theme>, key?: string) => editor.apply((d) => updateTheme(d, { ...d.theme, ...patch }), key)
  const setLayout = (patch: Partial<Layout>) => set({ layout: { ...layout, ...patch } })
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
    </div>
  )
}

/** Dados do negócio, cabeçalho e rodapé. */
export function SitePanel({ editor }: { editor: EditorApi }) {
  const doc = editor.doc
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
      <Group title="Dados do negócio" description="Usados nos botões de contato, WhatsApp, rodapé e dados estruturados (SEO local). Aplicados ao sair do campo.">
        {field("name", "Nome", 120)}
        {field("category", "Categoria", 120)}
        {field("phone", "Telefone / WhatsApp", 40, "Com DDD. Sem telefone, os botões levam ao contato.")}
        {field("email", "E-mail", 254)}
        {field("address", "Endereço", 400)}
        <div className="grid grid-cols-[1fr_80px] gap-2">
          {field("city", "Cidade", 120)}
          {field("state", "UF", 80)}
        </div>
      </Group>
      {header ? (
        <Group title="Cabeçalho">
          <div className="grid gap-1.5">
            <Label htmlFor="hdr-brand" className="text-xs">Nome exibido</Label>
            <Input id="hdr-brand" defaultValue={header.brand} maxLength={80}
              onChange={(e) => e.target.value.trim() && editor.apply((d) => updateHeader(d, { ...header, brand: e.target.value }), "header:brand")} />
          </div>
          {header.cta ? (
            <div className="grid gap-1.5">
              <Label htmlFor="hdr-cta" className="text-xs">Texto do botão</Label>
              <Input id="hdr-cta" defaultValue={header.cta.label} maxLength={60}
                onChange={(e) => header.cta && e.target.value.trim() && editor.apply((d) => updateHeader(d, { ...header, cta: { label: e.target.value, href: header.cta?.href ?? "#contato" } }), "header:cta")} />
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">Os links do menu acompanham as páginas do site (aba Páginas e SEO).</p>
        </Group>
      ) : null}
      {footer ? (
        <Group title="Rodapé">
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
        </Group>
      ) : null}
    </div>
  )
}
