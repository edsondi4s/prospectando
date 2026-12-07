import { z } from "zod"

/**
 * Tela de carregamento do site publicado e logotipo em SVG para animar.
 *
 * O SVG enviado nunca vai para o documento como texto: é convertido no editor
 * para uma lista fechada de formas (caminho, círculo, retângulo…) com
 * atributos validados aqui (números, cores em hex, comandos de caminho). O
 * renderer recria as formas com React. Script, eventos, links, imagens,
 * textos e estilos externos não têm onde entrar.
 */

const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i
const NUM = z.number().finite().min(-1_000_000).max(1_000_000)
/** Comandos e números de `d` (sem letras fora dos comandos SVG). */
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/
const POINTS = /^[0-9eE.,+\-\s]+$/
const TRANSFORM = /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\(\s*[-+0-9.eE,\s]{0,120}\)\s*,?)+\s*$/

export const svgPaintSchema = z.union([z.string().regex(HEX), z.enum(["none", "currentColor"])])
export type SvgPaint = z.infer<typeof svgPaintSchema>

const paint = {
  fill: svgPaintSchema.optional(),
  stroke: svgPaintSchema.optional(),
  strokeWidth: z.number().finite().min(0).max(100_000).optional(),
  strokeLinecap: z.enum(["butt", "round", "square"]).optional(),
  strokeLinejoin: z.enum(["miter", "round", "bevel"]).optional(),
  opacity: z.number().min(0).max(1).optional(),
  fillRule: z.enum(["nonzero", "evenodd"]).optional(),
  transform: z.string().max(600).regex(TRANSFORM).optional(),
}

export const svgShapeSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("path"), d: z.string().min(1).max(60_000).regex(PATH_D), ...paint }).strict(),
  z.object({ t: z.literal("circle"), cx: NUM, cy: NUM, r: NUM.min(0), ...paint }).strict(),
  z.object({ t: z.literal("ellipse"), cx: NUM, cy: NUM, rx: NUM.min(0), ry: NUM.min(0), ...paint }).strict(),
  z.object({ t: z.literal("rect"), x: NUM, y: NUM, width: NUM.min(0), height: NUM.min(0), rx: NUM.min(0).optional(), ry: NUM.min(0).optional(), ...paint }).strict(),
  z.object({ t: z.literal("line"), x1: NUM, y1: NUM, x2: NUM, y2: NUM, ...paint }).strict(),
  z.object({ t: z.enum(["polygon", "polyline"]), points: z.string().min(1).max(20_000).regex(POINTS), ...paint }).strict(),
])
export type SvgShape = z.infer<typeof svgShapeSchema>

export const SVG_LOGO_MAX_SHAPES = 400
export const SVG_LOGO_MAX_CHARS = 150_000

export const svgLogoSchema = z
  .object({
    viewBox: z.tuple([NUM, NUM, NUM.positive(), NUM.positive()]),
    shapes: z.array(svgShapeSchema).min(1).max(SVG_LOGO_MAX_SHAPES),
  })
  .strict()
  .refine((l) => JSON.stringify(l.shapes).length <= SVG_LOGO_MAX_CHARS, { message: "Logotipo SVG grande demais.", path: ["shapes"] })
export type SvgLogo = z.infer<typeof svgLogoSchema>

export const LOADER_OPTIONS = {
  /** Indicador de carregamento abaixo do logotipo. */
  indicator: ["spinner", "dots", "bar", "counter", "none"],
  /** Animação do logotipo (desenhar e preencher, peças em sequência, pulsar, surgir). */
  logo: ["draw", "stagger", "pulse", "fade"],
  /** Saída da tela: esmaecer, cortina para cima, zoom ou abrir ao meio. */
  exit: ["fade", "slide-up", "zoom", "split"],
  /** Fundo: cor de fundo do site, cor da marca ou cor do texto (escuro). */
  background: ["background", "primary", "text"],
} as const

export const loaderSchema = z
  .object({
    enabled: z.boolean(),
    indicator: z.enum(LOADER_OPTIONS.indicator),
    logoAnimation: z.enum(LOADER_OPTIONS.logo),
    exit: z.enum(LOADER_OPTIONS.exit),
    background: z.enum(LOADER_OPTIONS.background),
    /** Logotipo em SVG (formas validadas). Sem ele, usa o logotipo do cabeçalho ou a inicial. */
    logo: svgLogoSchema.optional(),
  })
  .strict()
export type Loader = z.infer<typeof loaderSchema>

export const LOADER_DEFAULTS: Loader = { enabled: false, indicator: "bar", logoAnimation: "draw", exit: "fade", background: "background" }

/** Combinações prontas para escolher com um clique. */
export const LOADER_PRESETS: { id: string; label: string; value: Pick<Loader, "indicator" | "logoAnimation" | "exit" | "background"> }[] = [
  { id: "elegante", label: "Elegante", value: { logoAnimation: "draw", indicator: "bar", exit: "fade", background: "background" } },
  { id: "cortina", label: "Cortina", value: { logoAnimation: "stagger", indicator: "dots", exit: "slide-up", background: "primary" } },
  { id: "impacto", label: "Impacto", value: { logoAnimation: "pulse", indicator: "counter", exit: "split", background: "text" } },
  { id: "classico", label: "Clássico", value: { logoAnimation: "fade", indicator: "spinner", exit: "zoom", background: "background" } },
  { id: "minimo", label: "Mínimo", value: { logoAnimation: "fade", indicator: "none", exit: "fade", background: "background" } },
]

/* ------------------------------------------------------------------------ */
/* Conversão do SVG enviado (no navegador, com DOMParser; nos testes, objetos) */
/* ------------------------------------------------------------------------ */

/** O mínimo de um elemento DOM que a conversão usa. */
export interface SvgElementLike {
  readonly tagName: string
  getAttribute(name: string): string | null
  readonly children: ArrayLike<SvgElementLike>
  readonly textContent: string | null
}

interface Inherited {
  fill?: SvgPaint | undefined
  stroke?: SvgPaint | undefined
  strokeWidth?: number | undefined
  strokeLinecap?: SvgShape["strokeLinecap"]
  strokeLinejoin?: SvgShape["strokeLinejoin"]
  fillRule?: SvgShape["fillRule"]
  opacity: number
  transform: string[]
}

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500",
  purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080", teal: "#008080", maroon: "#800000",
}

const SKIP = new Set(["defs", "style", "title", "desc", "metadata", "clippath", "mask", "lineargradient", "radialgradient", "pattern", "symbol", "filter", "marker", "sodipodi:namedview", "inkscape:perspective"])
const DROP_LABEL: Record<string, string> = { text: "textos (converta em contornos)", tspan: "textos (converta em contornos)", image: "imagens", use: "elementos repetidos (use)", foreignobject: "conteúdo HTML", script: "scripts" }

function hex2(n: number) {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
}

/** Cor SVG/CSS → hex (ou none/currentColor). `undefined` = não reconhecida. */
export function normalizeSvgColor(raw: string): SvgPaint | undefined {
  const v = raw.trim().toLowerCase()
  if (v === "none" || v === "transparent") return "none"
  if (v === "currentcolor") return "currentColor"
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  if (short) return `#${[short[1], short[2], short[3]].map((c) => (c ?? "0").repeat(2)).join("")}`
  if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/.test(v)) return v
  const rgb = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v)
  if (rgb) {
    const ch = (s = "0") => (s.endsWith("%") ? (parseFloat(s) * 255) / 100 : parseFloat(s))
    const a = rgb[4] === undefined ? 1 : rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4])
    return `#${hex2(ch(rgb[1]))}${hex2(ch(rgb[2]))}${hex2(ch(rgb[3]))}${a < 1 ? hex2(a * 255) : ""}`
  }
  return NAMED[v]
}

function num(raw: string | null | undefined): number | undefined {
  if (raw == null) return undefined
  const t = raw.trim()
  if (t.endsWith("%")) return undefined
  const n = parseFloat(t)
  return Number.isFinite(n) ? n : undefined
}

/** Regras simples de `<style>` por classe (exportação do Illustrator/Figma). */
function classRules(css: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>()
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls = parseDecls(m[2] ?? "")
    for (const sel of (m[1] ?? "").split(",")) {
      const cls = /^\s*\.([\w-]+)\s*$/.exec(sel)?.[1]
      if (cls) rules.set(cls, { ...rules.get(cls), ...decls })
    }
  }
  return rules
}

function parseDecls(style: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of style.split(";")) {
    const i = part.indexOf(":")
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim()
  }
  return out
}

const tag = (el: SvgElementLike) => el.tagName.toLowerCase().replace(/^svg:/, "")

/**
 * Converte um `<svg>` já analisado em formas validadas. Grupos são achatados
 * (transformações e cores herdadas vão para cada forma). Devolve também o que
 * foi descartado, para avisar o usuário.
 */
export function svgToLogo(root: SvgElementLike): { ok: true; logo: SvgLogo; dropped: string[] } | { ok: false; error: string } {
  if (tag(root) !== "svg") return { ok: false, error: "O arquivo não é um SVG." }
  const [vx, vy, vw, vh, ...extra] = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number)
  const w = num(root.getAttribute("width"))
  const h = num(root.getAttribute("height"))
  const viewBox: [number, number, number, number] | null =
    extra.length === 0 && vx !== undefined && vy !== undefined && vw !== undefined && vh !== undefined && [vx, vy, vw, vh].every(Number.isFinite) && vw > 0 && vh > 0
      ? [vx, vy, vw, vh]
      : w && h ? [0, 0, w, h] : null
  if (!viewBox) return { ok: false, error: "O SVG precisa de viewBox ou de largura e altura." }

  const css = new Map<string, Record<string, string>>()
  const collectStyles = (el: SvgElementLike) => {
    if (tag(el) === "style") for (const [k, v] of classRules(el.textContent ?? "")) css.set(k, { ...css.get(k), ...v })
    for (const c of Array.from(el.children)) collectStyles(c)
  }
  collectStyles(root)

  const shapes: SvgShape[] = []
  const dropped = new Set<string>()
  let tooMany = false

  const props = (el: SvgElementLike): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const cls of (el.getAttribute("class") ?? "").split(/\s+/)) Object.assign(out, css.get(cls))
    for (const a of ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "fill-rule", "display", "visibility"]) {
      const v = el.getAttribute(a)
      if (v != null) out[a] = v
    }
    return { ...out, ...parseDecls(el.getAttribute("style") ?? "") }
  }

  const paintOf = (raw: string | undefined, prev: SvgPaint | undefined): SvgPaint | undefined => {
    if (raw === undefined || raw === "inherit") return prev
    if (/^url\(/i.test(raw.trim())) {
      dropped.add("degradês e padrões (viram a cor do texto)")
      return "currentColor"
    }
    const c = normalizeSvgColor(raw)
    if (!c) dropped.add(`cor "${raw.slice(0, 20)}"`)
    return c ?? prev
  }

  const visit = (el: SvgElementLike, parent: Inherited) => {
    if (tooMany) return
    const t = tag(el)
    if (SKIP.has(t)) return
    if (DROP_LABEL[t]) {
      dropped.add(DROP_LABEL[t])
      return
    }
    const p = props(el)
    if (p.display === "none" || p.visibility === "hidden") return
    const tr = el.getAttribute("transform")
    const lc = p["stroke-linecap"]
    const lj = p["stroke-linejoin"]
    const fr = p["fill-rule"]
    const inh: Inherited = {
      fill: paintOf(p.fill, parent.fill),
      stroke: paintOf(p.stroke, parent.stroke),
      strokeWidth: num(p["stroke-width"]) ?? parent.strokeWidth,
      strokeLinecap: lc === "butt" || lc === "round" || lc === "square" ? lc : parent.strokeLinecap,
      strokeLinejoin: lj === "miter" || lj === "round" || lj === "bevel" ? lj : parent.strokeLinejoin,
      fillRule: fr === "evenodd" || fr === "nonzero" ? fr : parent.fillRule,
      opacity: parent.opacity * (num(p.opacity) ?? 1) * (t === "g" || t === "svg" || t === "a" ? 1 : (num(p["fill-opacity"]) ?? 1)),
      transform: tr && el !== root ? [...parent.transform, tr.trim()] : parent.transform,
    }
    if (t === "g" || t === "a" || el === root || t === "svg") {
      for (const c of Array.from(el.children)) visit(c, inh)
      return
    }
    const common = {
      ...(inh.fill !== undefined ? { fill: inh.fill } : {}),
      ...(inh.stroke !== undefined ? { stroke: inh.stroke } : {}),
      ...(inh.strokeWidth !== undefined ? { strokeWidth: inh.strokeWidth } : {}),
      ...(inh.strokeLinecap ? { strokeLinecap: inh.strokeLinecap } : {}),
      ...(inh.strokeLinejoin ? { strokeLinejoin: inh.strokeLinejoin } : {}),
      ...(inh.fillRule ? { fillRule: inh.fillRule } : {}),
      ...(inh.opacity < 1 ? { opacity: Math.round(inh.opacity * 1000) / 1000 } : {}),
      ...(inh.transform.length ? { transform: inh.transform.join(" ") } : {}),
    }
    const a = (n: string) => num(el.getAttribute(n))
    let shape: SvgShape | null = null
    if (t === "path") {
      const d = (el.getAttribute("d") ?? "").replace(/\s+/g, " ").trim()
      if (d) shape = { t: "path", d, ...common }
    } else if (t === "circle") {
      const r = a("r")
      if (r !== undefined) shape = { t: "circle", cx: a("cx") ?? 0, cy: a("cy") ?? 0, r, ...common }
    } else if (t === "ellipse") {
      const rx = a("rx")
      const ry = a("ry")
      if (rx !== undefined && ry !== undefined) shape = { t: "ellipse", cx: a("cx") ?? 0, cy: a("cy") ?? 0, rx, ry, ...common }
    } else if (t === "rect") {
      const width = a("width")
      const height = a("height")
      const rx = a("rx")
      const ry = a("ry")
      if (width !== undefined && height !== undefined) shape = { t: "rect", x: a("x") ?? 0, y: a("y") ?? 0, width, height, ...(rx !== undefined ? { rx } : {}), ...(ry !== undefined ? { ry } : {}), ...common }
    } else if (t === "line") {
      shape = { t: "line", x1: a("x1") ?? 0, y1: a("y1") ?? 0, x2: a("x2") ?? 0, y2: a("y2") ?? 0, ...common }
    } else if (t === "polygon" || t === "polyline") {
      const points = (el.getAttribute("points") ?? "").replace(/\s+/g, " ").trim()
      if (points) shape = { t, points, ...common }
    } else {
      dropped.add(`<${t}>`)
      return
    }
    if (!shape) return
    const ok = svgShapeSchema.safeParse(shape)
    if (!ok.success) {
      dropped.add("formas com atributos inválidos")
      return
    }
    if (shapes.length >= SVG_LOGO_MAX_SHAPES) {
      tooMany = true
      return
    }
    shapes.push(ok.data)
  }
  visit(root, { opacity: 1, transform: [] })

  if (tooMany) return { ok: false, error: `Logotipo complexo demais (mais de ${String(SVG_LOGO_MAX_SHAPES)} formas). Simplifique o SVG.` }
  if (shapes.length === 0) return { ok: false, error: "Nenhuma forma utilizável no SVG (textos precisam ser convertidos em contornos)." }
  const parsed = svgLogoSchema.safeParse({ viewBox, shapes })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "SVG inválido." }
  return { ok: true, logo: parsed.data, dropped: [...dropped] }
}
