"use client"

import { ICONS, SECTION_CONTENT_SCHEMAS, type SectionKind } from "@leadstudio/site-schema"
import { Button } from "@leadstudio/ui/button"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

/**
 * Formulário do conteúdo de uma seção, gerado a partir de uma especificação
 * por tipo. Cada alteração válida (pelo schema do tipo) é aplicada na hora;
 * enquanto inválida, fica só no formulário com a mensagem de erro.
 */

type Leaf =
  | { key: string; label: string; type: "text"; max: number; hint?: string }
  | { key: string; label: string; type: "textarea"; max: number; hint?: string }
  | { key: string; label: string; type: "icon" }

type FieldSpec =
  | Leaf
  | { key: string; label: string; type: "cta" }
  | { key: string; label: string; type: "bool"; hint?: string }
  | { key: string; label: string; type: "strings"; min: number; max: number; itemMax: number; multiline: boolean; itemLabel: string }
  | { key: string; label: string; type: "items"; min: number; max: number; fields: Leaf[]; itemLabel: string; empty: Record<string, string> }

const FEATURE_FIELDS: Leaf[] = [
  { key: "title", label: "Título", type: "text", max: 80 },
  { key: "description", label: "Descrição", type: "textarea", max: 300 },
  { key: "icon", label: "Ícone", type: "icon" },
]

const SPECS: Record<SectionKind, FieldSpec[]> = {
  hero: [
    { key: "eyebrow", label: "Rótulo acima do título", type: "text", max: 60, hint: "Opcional. Ex.: cidade ou especialidade." },
    { key: "headline", label: "Título principal", type: "text", max: 90 },
    { key: "subheadline", label: "Subtítulo", type: "textarea", max: 240 },
    { key: "primaryCta", label: "Botão", type: "cta" },
    { key: "imageDescription", label: "Descrição da foto", type: "text", max: 200, hint: "Também é o texto alternativo (acessibilidade e SEO)." },
    { key: "tags", label: "Etiquetas sobre a foto", type: "strings", min: 0, max: 6, itemMax: 40, multiline: false, itemLabel: "Etiqueta" },
    { key: "slides", label: "Fotos extras do carrossel (descrições)", type: "strings", min: 0, max: 4, itemMax: 200, multiline: false, itemLabel: "Foto" },
  ],
  about: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "paragraphs", label: "Parágrafos", type: "strings", min: 1, max: 3, itemMax: 600, multiline: true, itemLabel: "Parágrafo" },
    { key: "highlights", label: "Destaques", type: "strings", min: 0, max: 4, itemMax: 120, multiline: false, itemLabel: "Destaque" },
    { key: "imageDescription", label: "Descrição da foto", type: "text", max: 200, hint: "Também é o texto alternativo." },
  ],
  services: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "intro", label: "Introdução", type: "textarea", max: 300, hint: "Opcional." },
    { key: "items", label: "Serviços", type: "items", min: 2, max: 8, fields: FEATURE_FIELDS, itemLabel: "Serviço", empty: { title: "Novo serviço", description: "Descreva o serviço.", icon: "check" } },
  ],
  benefits: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "intro", label: "Introdução", type: "textarea", max: 300, hint: "Opcional." },
    { key: "items", label: "Diferenciais", type: "items", min: 2, max: 6, fields: FEATURE_FIELDS, itemLabel: "Diferencial", empty: { title: "Novo diferencial", description: "Explique o diferencial.", icon: "star" } },
  ],
  gallery: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "images", label: "Fotos", type: "items", min: 3, max: 6, fields: [{ key: "description", label: "Descrição", type: "text", max: 200 }], itemLabel: "Foto", empty: { description: "Nova foto" } },
  ],
  faq: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    {
      key: "items", label: "Perguntas", type: "items", min: 2, max: 6, itemLabel: "Pergunta",
      fields: [{ key: "question", label: "Pergunta", type: "text", max: 160 }, { key: "answer", label: "Resposta", type: "textarea", max: 600 }],
      empty: { question: "Nova pergunta?", answer: "Escreva a resposta." },
    },
  ],
  cta: [
    { key: "headline", label: "Título", type: "text", max: 90 },
    { key: "text", label: "Texto", type: "textarea", max: 300 },
    { key: "cta", label: "Botão", type: "cta" },
  ],
  contact: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "text", label: "Texto", type: "textarea", max: 300 },
    { key: "showForm", label: "Mostrar formulário de contato", type: "bool", hint: "O formulário envia mensagens quando o site for publicado." },
  ],
  catalog: [
    { key: "heading", label: "Título", type: "text", max: 80 },
    { key: "intro", label: "Introdução", type: "textarea", max: 300, hint: "Opcional." },
    { key: "orderLabel", label: "Texto do botão de pedido", type: "text", max: 40, hint: "Opcional. Padrão: “Pedir pelo WhatsApp”. O botão abre o WhatsApp do negócio com o nome e o preço do item." },
    {
      key: "items", label: "Produtos e serviços", type: "items", min: 1, max: 24, itemLabel: "Item",
      fields: [
        { key: "name", label: "Nome", type: "text", max: 80 },
        { key: "category", label: "Categoria (opcional)", type: "text", max: 40 },
        { key: "price", label: "Preço (vazio = “Sob consulta”)", type: "text", max: 40 },
        { key: "summary", label: "Resumo (aparece no card)", type: "textarea", max: 200 },
        { key: "description", label: "Descrição completa (página do item)", type: "textarea", max: 2000 },
        { key: "imageDescription", label: "Descrição da foto", type: "text", max: 200 },
      ],
      empty: { name: "Novo item", category: "", price: "", summary: "Descreva em uma frase o que está incluído.", description: "", imageDescription: "Foto do novo item" },
    },
  ],
  ticker: [
    { key: "items", label: "Palavras da faixa", type: "strings", min: 3, max: 12, itemMax: 40, multiline: false, itemLabel: "Palavra" },
  ],
}

const CTA_TARGETS = [
  { id: "contact", label: "Seção de contato" },
  { id: "whatsapp", label: "WhatsApp do negócio" },
  { id: "phone", label: "Ligar para o negócio" },
  { id: "services", label: "Seção de serviços" },
] as const

const ICON_LABELS: Record<string, string> = {
  check: "Confirmação", star: "Estrela", phone: "Telefone", mail: "E-mail", "map-pin": "Local", clock: "Relógio", calendar: "Calendário",
  heart: "Coração", shield: "Escudo", sparkles: "Brilho", truck: "Entrega", wrench: "Ferramenta", scissors: "Tesoura", utensils: "Talheres",
  coffee: "Café", stethoscope: "Saúde", paw: "Pet", car: "Carro", home: "Casa", briefcase: "Maleta", "graduation-cap": "Educação",
  dumbbell: "Academia", leaf: "Folha", camera: "Câmera", music: "Música", "shopping-bag": "Compras", users: "Pessoas", award: "Prêmio",
  "message-circle": "Mensagem", instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp",
}

type Content = Record<string, unknown>

/** Item novo: descrições de foto repetidas ganham número (cada item com a sua foto). */
function newItem(empty: Record<string, string>, list: readonly unknown[]): Record<string, string> {
  const item = { ...empty }
  for (const key of ["description", "imageDescription"]) {
    const base = item[key]
    if (base === undefined) continue
    let value = base
    for (let i = 2; list.some((x) => (x as Record<string, unknown> | null)?.[key] === value); i++) value = `${base} ${String(i)}`
    item[key] = value
  }
  return item
}

function errorsOf(kind: SectionKind, content: Content): Map<string, string> {
  const res = SECTION_CONTENT_SCHEMAS[kind].safeParse(content)
  const out = new Map<string, string>()
  if (res.success) return out
  for (const issue of res.error.issues) {
    const key = issue.path.join(".")
    if (!out.has(key)) out.set(key, issue.code === "too_small" ? "Campo obrigatório ou curto demais." : issue.code === "too_big" ? "Texto longo demais." : issue.message)
  }
  return out
}

export function ContentForm({ kind, initial, onValid }: { kind: SectionKind; initial: unknown; onValid: (content: unknown, field: string) => void }) {
  const [draft, setDraft] = useState<Content>(() => structuredClone(initial as Content))
  const errors = errorsOf(kind, draft)
  const baseId = useId()
  const lastSent = useRef(JSON.stringify(initial))

  // Desfazer/refazer: o conteúdo mudou fora do formulário.
  useEffect(() => {
    const json = JSON.stringify(initial)
    if (json !== lastSent.current) {
      lastSent.current = json
      setDraft(structuredClone(initial as Content))
    }
  }, [initial])

  const change = (next: Content, field: string) => {
    setDraft(next)
    const res = SECTION_CONTENT_SCHEMAS[kind].safeParse(next)
    if (res.success) {
      lastSent.current = JSON.stringify(res.data)
      onValid(res.data, field)
    }
  }

  return (
    <div className="grid gap-4">
      {SPECS[kind].map((spec) => (
        <FieldView key={spec.key} spec={spec} id={`${baseId}-${spec.key}`} value={draft[spec.key]} errors={errors} path={spec.key}
          onChange={(v) => change({ ...draft, [spec.key]: v }, spec.key)} />
      ))}
    </div>
  )
}

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={value.length > max ? "text-danger-text" : "text-muted-foreground"}>{value.length}/{max}</span>
}

function LeafInput({ spec, id, value, onChange, error }: { spec: Leaf; id: string; value: unknown; onChange: (v: string) => void; error?: string | undefined }) {
  const v = typeof value === "string" ? value : ""
  const invalid = error ? true : undefined
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <Label htmlFor={id}>{spec.label}</Label>
        {spec.type !== "icon" ? <Counter value={v} max={spec.max} /> : null}
      </div>
      {spec.type === "icon" ? (
        <NativeSelect id={id} value={v} onChange={(e) => onChange(e.target.value)}>
          {ICONS.map((icon) => (
            <option key={icon} value={icon}>{ICON_LABELS[icon] ?? icon}</option>
          ))}
        </NativeSelect>
      ) : spec.type === "textarea" ? (
        <Textarea id={id} rows={3} value={v} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} value={v} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} />
      )}
      {error ? <p role="alert" className="text-xs text-danger-text">{error}</p> : "hint" in spec && spec.hint ? <p className="text-xs text-muted-foreground">{spec.hint}</p> : null}
    </div>
  )
}

function move<T>(list: T[], i: number, delta: number): T[] {
  const next = [...list]
  const j = i + delta
  if (j < 0 || j >= next.length) return list
  const [item] = next.splice(i, 1)
  if (item !== undefined) next.splice(j, 0, item)
  return next
}

function ListControls({ i, count, min, onMove, onRemove, label }: { i: number; count: number; min: number; onMove: (d: number) => void; onRemove: () => void; label: string }) {
  return (
    <span className="flex items-center gap-0.5">
      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Mover ${label} para cima`} disabled={i === 0} onClick={() => onMove(-1)}><ArrowUp /></Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Mover ${label} para baixo`} disabled={i === count - 1} onClick={() => onMove(1)}><ArrowDown /></Button>
      <Button type="button" size="icon-sm" variant="danger-ghost" aria-label={`Remover ${label}`} disabled={count <= min} onClick={onRemove}><Trash2 /></Button>
    </span>
  )
}

function FieldView({ spec, id, value, errors, path, onChange }: { spec: FieldSpec; id: string; value: unknown; errors: Map<string, string>; path: string; onChange: (v: unknown) => void }) {
  switch (spec.type) {
    case "text":
    case "textarea":
    case "icon":
      return <LeafInput spec={spec} id={id} value={value} onChange={onChange} error={errors.get(path)} />
    case "bool":
      return (
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <Label htmlFor={id}>{spec.label}</Label>
            {spec.hint ? <p className="text-xs text-muted-foreground">{spec.hint}</p> : null}
          </div>
          <Switch id={id} checked={value === true} onCheckedChange={(v) => onChange(v)} />
        </div>
      )
    case "cta": {
      const cta = (value ?? { label: "", target: "contact" }) as { label: string; target: string }
      return (
        <fieldset className="grid gap-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-medium">{spec.label}</legend>
          <LeafInput spec={{ key: "label", label: "Texto do botão", type: "text", max: 40 }} id={`${id}-label`} value={cta.label}
            error={errors.get(`${path}.label`)} onChange={(label) => onChange({ ...cta, label })} />
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-target`} className="text-xs">Leva para</Label>
            <NativeSelect id={`${id}-target`} value={cta.target} onChange={(e) => onChange({ ...cta, target: e.target.value })}>
              {CTA_TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Sem telefone cadastrado, WhatsApp e ligação levam ao contato.</p>
          </div>
        </fieldset>
      )
    }
    case "strings": {
      const list = Array.isArray(value) ? (value as string[]) : []
      return (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{spec.label}</legend>
          {list.map((item, i) => (
            <div key={i} className="grid gap-1 rounded-lg border border-border p-2.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={`${id}-${String(i)}`}>{spec.itemLabel} {i + 1}</Label>
                <ListControls i={i} count={list.length} min={spec.min} label={`${spec.itemLabel.toLowerCase()} ${String(i + 1)}`}
                  onMove={(d) => onChange(move(list, i, d))} onRemove={() => onChange(list.filter((_, j) => j !== i))} />
              </div>
              {spec.multiline ? (
                <Textarea id={`${id}-${String(i)}`} rows={4} value={item} aria-invalid={errors.has(`${path}.${String(i)}`) || undefined}
                  onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))} />
              ) : (
                <Input id={`${id}-${String(i)}`} value={item} aria-invalid={errors.has(`${path}.${String(i)}`) || undefined}
                  onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))} />
              )}
              <div className="flex justify-between text-xs">
                <span role={errors.has(`${path}.${String(i)}`) ? "alert" : undefined} className="text-danger-text">{errors.get(`${path}.${String(i)}`)}</span>
                <Counter value={item} max={spec.itemMax} />
              </div>
            </div>
          ))}
          {list.length < spec.max ? (
            <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => onChange([...list, spec.multiline ? "Novo parágrafo." : "Novo destaque"])}>
              <Plus /> Adicionar {spec.itemLabel.toLowerCase()}
            </Button>
          ) : null}
        </fieldset>
      )
    }
    case "items": {
      const list = Array.isArray(value) ? (value as Record<string, string>[]) : []
      return (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{spec.label}</legend>
          {errors.get(path) ? <p role="alert" className="text-xs text-danger-text">{errors.get(path)}</p> : null}
          {list.map((item, i) => (
            <div key={i} className="grid gap-2.5 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{spec.itemLabel} {i + 1}</span>
                <ListControls i={i} count={list.length} min={spec.min} label={`${spec.itemLabel.toLowerCase()} ${String(i + 1)}`}
                  onMove={(d) => onChange(move(list, i, d))} onRemove={() => onChange(list.filter((_, j) => j !== i))} />
              </div>
              {spec.fields.map((f) => (
                <LeafInput key={f.key} spec={f} id={`${id}-${String(i)}-${f.key}`} value={item[f.key]} error={errors.get(`${path}.${String(i)}.${f.key}`)}
                  onChange={(v) => onChange(list.map((x, j) => (j === i ? { ...x, [f.key]: v } : x)))} />
              ))}
            </div>
          ))}
          {list.length < spec.max ? (
            <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => onChange([...list, newItem(spec.empty, list)])}>
              <Plus /> Adicionar {spec.itemLabel.toLowerCase()}
            </Button>
          ) : null}
        </fieldset>
      )
    }
  }
}
