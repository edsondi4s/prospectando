import {
  bestTextOn,
  contrastRatio,
  layoutHeroFor,
  mixHex,
  type HeaderVariant,
  type Layout,
  type Look,
  type Motion,
  type ReferencePlan,
  type Theme,
  type VisualReference,
  visualReferenceSchema,
} from "@leadstudio/site-schema"
import { parse as parseHtml } from "parse5"
import postcss, { type Root } from "postcss"
import { distance, isVivid, luminance, parseColor } from "./colors"
import { displayName, matchFont, primaryFamily, type FontMatch } from "./fonts"

/**
 * Lê o HTML e o CSS de um site de referência e traduz o estilo para os
 * tokens do catálogo (VisualReference). É heurística e determinística: nada
 * é executado, nenhum texto, imagem ou marca da referência é guardado.
 */

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

interface El {
  tag: string
  attrs: Map<string, string>
  children: El[]
  text: string
  parent: El | null
}

interface P5Node {
  nodeName: string
  tagName?: string
  attrs?: { name: string; value: string }[]
  childNodes?: P5Node[]
  content?: P5Node
  value?: string
}

const SKIP = new Set(["script", "noscript", "svg", "template", "iframe", "canvas"])
const MAX_ELEMENTS = 40_000

function toTree(doc: P5Node): { root: El; scripts: string[]; styles: string[]; count: number } {
  const scripts: string[] = []
  const styles: string[] = []
  let count = 0
  const root: El = { tag: "#root", attrs: new Map(), children: [], text: "", parent: null }
  const visit = (node: P5Node, parent: El) => {
    for (const child of node.childNodes ?? []) {
      if (count > MAX_ELEMENTS) return
      if (child.nodeName === "#text") {
        parent.text += child.value ?? ""
        continue
      }
      if (!child.tagName) continue
      count++
      const attrs = new Map((child.attrs ?? []).map((a) => [a.name.toLowerCase(), a.value] as const))
      const el: El = { tag: child.tagName.toLowerCase(), attrs, children: [], text: "", parent }
      parent.children.push(el)
      if (el.tag === "script") {
        const src = attrs.get("src")
        scripts.push(src ?? (child.childNodes ?? []).map((c) => c.value ?? "").join("").slice(0, 20_000))
        continue
      }
      if (el.tag === "style") {
        styles.push((child.childNodes ?? []).map((c) => c.value ?? "").join(""))
        continue
      }
      if (SKIP.has(el.tag)) continue
      visit(child, el)
    }
  }
  visit(doc, root)
  return { root, scripts, styles, count }
}

function* walk(el: El): Generator<El> {
  for (const c of el.children) {
    yield c
    yield* walk(c)
  }
}

const tokensOf = (el: El) => `${el.tag} ${el.attrs.get("id") ?? ""} ${el.attrs.get("class") ?? ""} ${el.attrs.get("aria-label") ?? ""} ${el.attrs.get("data-testid") ?? ""}`.toLowerCase()

function textOf(el: El, limit = 400): string {
  let out = el.text
  for (const d of walk(el)) {
    if (out.length > limit) break
    out += ` ${d.text}`
  }
  return out.replace(/\s+/g, " ").trim().slice(0, limit)
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

function find(el: El, pred: (e: El) => boolean): El | null {
  for (const d of walk(el)) if (pred(d)) return d
  return null
}

function findAll(el: El, pred: (e: El) => boolean, max = 200): El[] {
  const out: El[] = []
  for (const d of walk(el)) {
    if (pred(d)) out.push(d)
    if (out.length >= max) break
  }
  return out
}

/** Resolve URLs de folhas de estilo da página (rel=stylesheet, sem `media=print`). */
export function stylesheetUrls(html: string, base: URL): URL[] {
  const { root } = toTree(parseHtml(html) as unknown as P5Node)
  const out: URL[] = []
  for (const el of walk(root)) {
    if (el.tag !== "link") continue
    const rel = (el.attrs.get("rel") ?? "").toLowerCase().split(/\s+/)
    const asStyle = rel.includes("preload") && el.attrs.get("as") === "style"
    if (!rel.includes("stylesheet") && !asStyle) continue
    if ((el.attrs.get("media") ?? "").toLowerCase() === "print") continue
    const href = el.attrs.get("href")
    if (!href) continue
    try {
      const url = new URL(href, base)
      if (url.hostname === "fonts.googleapis.com") continue
      if (!out.some((u) => u.href === url.href)) out.push(url)
    } catch {
      // ignora href inválido
    }
  }
  return out
}

/** URLs de `@import` de um CSS (um nível). */
export function cssImports(css: string, base: URL): URL[] {
  const out: URL[] = []
  for (const m of css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?/gi)) {
    try {
      const url = new URL(m[1] ?? "", base)
      if (url.hostname !== "fonts.googleapis.com") out.push(url)
    } catch {
      // ignora
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

interface Rule {
  selector: string
  decls: Map<string, string>
  /** Veio de `style="..."` num elemento (peso maior: é o que aparece de fato). */
  inline: boolean
}

function parseCss(css: string): Root | null {
  try {
    return postcss.parse(css)
  } catch {
    return null
  }
}

function collectRules(sources: string[], inline: Rule[]): { rules: Rule[]; vars: Map<string, string>; keyframes: string[] } {
  const rules: Rule[] = [...inline]
  const vars = new Map<string, string>()
  const keyframes: string[] = []
  for (const source of sources) {
    const root = parseCss(source)
    if (!root) continue
    root.walkAtRules(/keyframes$/i, (at) => {
      keyframes.push(at.params.toLowerCase())
    })
    root.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes$/i.test((rule.parent as { name: string }).name)) return
      const decls = new Map<string, string>()
      rule.walkDecls((d) => {
        if (d.prop.startsWith("--")) {
          const sel = rule.selector.toLowerCase()
          // Variáveis globais valem mais; as de componentes não sobrescrevem.
          if (/:root|html|body|^\*$|\[data-theme/.test(sel) || !vars.has(d.prop)) vars.set(d.prop, d.value)
        } else {
          decls.set(d.prop.toLowerCase(), d.value)
        }
      })
      if (decls.size > 0) rules.push({ selector: rule.selector.toLowerCase(), decls, inline: false })
    })
    if (rules.length > 60_000) break
  }
  return { rules, vars, keyframes }
}

function resolveVars(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 6 || !value.includes("var(")) return value
  const replaced = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_m, name: string, fallback?: string) => vars.get(name) ?? fallback ?? "")
  return resolveVars(replaced, vars, depth + 1)
}

/** Converte tamanhos CSS para px (rem/em = 16px; vw numa tela de 1440px; clamp/min/max: o maior). */
function toPx(value: string): number | null {
  const v = value.trim().toLowerCase()
  const fn = /^(clamp|max|min)\((.*)\)$/.exec(v)
  if (fn) {
    const parts = (fn[2] ?? "").split(",").map((p) => toPx(p)).filter((n): n is number => n !== null)
    return parts.length ? Math.max(...parts) : null
  }
  const calc = /^calc\((.*)\)$/.exec(v)
  if (calc) {
    const nums = [...(calc[1] ?? "").matchAll(/(-?[\d.]+)(px|rem|em|vw)/g)].map((m) => toPx(`${m[1] ?? ""}${m[2] ?? ""}`) ?? 0)
    return nums.length ? nums.reduce((a, b) => a + b, 0) : null
  }
  const m = /^(-?[\d.]+)(px|rem|em|vw|%)?$/.exec(v)
  if (!m) return null
  const n = parseFloat(m[1] ?? "")
  if (!Number.isFinite(n)) return null
  switch (m[2]) {
    case "rem":
    case "em":
      return n * 16
    case "vw":
      return n * 14.4
    case "%":
      return null
    default:
      return n
  }
}

const median = (xs: number[]) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)] ?? null
}

function msOf(value: string): number[] {
  return [...value.matchAll(/(\d*\.?\d+)(ms|s)\b/g)].map((m) => parseFloat(m[1] ?? "0") * (m[2] === "s" ? 1000 : 1)).filter((n) => n > 0 && n <= 3000)
}

// Classificação de seletores
const RE = {
  body: /(^|[\s,>])(html|body)([\s,.:#[>]|$)|:root/,
  heading: /(^|[\s,>])h[1-3]([\s,.:#[>]|$)|heading|headline|title(?!-bar)/,
  h1: /(^|[\s,>])h1([\s,.:#[>]|$)|display-?\d|hero[\w-]*(title|heading)|text-(5|6|7|8|9)xl/,
  para: /(^|[\s,>])(p|li)([\s,.:#[>]|$)|text|description|subtitle|lead|paragraph|copy/,
  button: /\b(btn|button|cta|w-button|elementor-button|wp-block-button__link|wp-element-button|framer-button|sqs-button)\b|(^|[\s,>])button([\s,.:#[>]|$)|\[type=.?submit/,
  card: /card|tile|(^|[\s.-])box([\s.-]|$)|panel|feature|service|elementor-widget-container|w-dyn-item/,
  header: /(^|[\s,>.#])(header|navbar|nav|topbar|site-header|masthead|main-nav|w-nav|elementor-location-header)([\s,.:#[>_-]|$)/,
  section: /(^|[\s,>])section([\s,.:#[>]|$)|\.section|elementor-section|e-con|w-section|block(?!quote)/,
  hero: /hero|banner|masthead|jumbotron|splash|cover|slider|intro|showcase/,
  nav: /menu-item|nav-link|nav__link|w-nav-link/,
}

const isHover = (sel: string) => sel.includes(":hover")

function decl(rule: Rule, prop: string, vars: Map<string, string>): string | undefined {
  const v = rule.decls.get(prop)
  return v === undefined ? undefined : resolveVars(v, vars)
}

function colorsIn(value: string | undefined): string[] {
  if (!value) return []
  const out: string[] = []
  for (const m of value.matchAll(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch)\([^)]*\)|\b(?:white|black)\b/gi)) {
    const c = parseColor(m[0])
    if (c) out.push(c)
  }
  return out
}

function bgOf(rule: Rule, vars: Map<string, string>): string | null {
  const v = decl(rule, "background-color", vars) ?? decl(rule, "background", vars)
  if (!v || /url\(|gradient/.test(v)) return v && /gradient/.test(v) ? (colorsIn(v)[0] ?? null) : null
  return colorsIn(v)[0] ?? null
}

class Counter<T> {
  private m = new Map<T, number>()
  add(key: T, weight = 1) {
    this.m.set(key, (this.m.get(key) ?? 0) + weight)
  }
  top(filter: (k: T) => boolean = () => true): T | null {
    let best: T | null = null
    let max = 0
    for (const [k, n] of this.m) if (filter(k) && n > max) [best, max] = [k, n]
    return best
  }
  get size() {
    return this.m.size
  }
}

// ---------------------------------------------------------------------------
// Análise
// ---------------------------------------------------------------------------

export interface ReferenceAnalysis {
  reference: VisualReference
  /** Frases curtas, em português, do que foi encontrado (para mostrar antes de criar). */
  notes: string[]
  /** Avisos (ex.: site montado por JavaScript, leitura parcial). */
  warnings: string[]
}

export interface AnalyzeInput {
  url: URL
  html: string
  css: string[]
}

type SectionKindGuess = "faq" | "gallery" | "testimonials" | "about" | "services" | "benefits" | "contact" | "cta" | "other"

interface SectionInfo {
  el: El
  kind: SectionKindGuess
  imgs: number
  video: boolean
  bgImage: boolean
  details: number
  form: boolean
  cards: number
  imgFirst: boolean
  centered: boolean
}

function guessKind(el: El): SectionKindGuess {
  const words = fold(`${tokensOf(el)} ${textOf(el, 160)}`)
  const details = findAll(el, (e) => e.tag === "details" || /accordion|faq|toggle/.test(tokensOf(e)), 20).length
  if (/faq|perguntas|duvidas|questions|preguntas/.test(words) || details >= 3) return "faq"
  if (/depoimento|testimonial|avaliac|review|o que (nossos )?clientes/.test(words)) return "testimonials"
  if (findAll(el, (e) => e.tag === "form", 1).length > 0 || /contato|contact|fale conosco|onde estamos|localizacao|endereco/.test(words)) return "contact"
  if (/galeria|gallery|portfolio|projetos|nossos trabalhos|instagram|fotos/.test(words) || findAll(el, (e) => e.tag === "img", 12).length >= 6) return "gallery"
  if (/sobre|about|quem somos|nossa historia|our story|history|a empresa/.test(words)) return "about"
  if (/diferencia|beneficio|benefit|por que|why|como funciona|how it works|etapas|passo|process|steps/.test(words)) return "benefits"
  if (/servic|services|solucoes|solutions|o que fazemos|especialidade|tratamento|cardapio|produtos|what we do/.test(words)) return "services"
  if (/agende|agendar|comece|get started|reserve|orcamento|fale com|vamos conversar|book/.test(words)) return "cta"
  return "other"
}

function sectionInfo(el: El, styleOf: (e: El) => Map<string, string>): SectionInfo {
  const imgs = findAll(el, (e) => e.tag === "img" || e.tag === "picture", 30)
  const heading = find(el, (e) => /^h[1-3]$/.test(e.tag))
  let imgFirst = false
  if (imgs[0] && heading) {
    for (const d of walk(el)) {
      if (d === imgs[0]) {
        imgFirst = true
        break
      }
      if (d === heading) break
    }
  }
  const inlineBg = [el, ...findAll(el, () => true, 6)].some((e) => /url\(/.test(e.attrs.get("style") ?? "") || /background-image/.test(styleOf(e).get("background-image") ?? "") || /url\(/.test(styleOf(e).get("background-image") ?? styleOf(e).get("background") ?? ""))
  const coverImg = imgs.some((i) => /bg|background|cover|backdrop|hero-image/.test(tokensOf(i)) || /object-fit:\s*cover/.test(i.attrs.get("style") ?? "") && /absolute/.test(i.attrs.get("style") ?? ""))
  const video = findAll(el, (e) => e.tag === "video" || (e.tag === "source" && /\.(mp4|webm)/.test(e.attrs.get("src") ?? "")), 1).length > 0 || /youtube|vimeo|background-video|bg-video|video-bg/.test(tokensOf(el))
  const style = styleOf(el)
  return {
    el,
    kind: guessKind(el),
    imgs: imgs.length,
    video,
    bgImage: inlineBg || coverImg,
    details: findAll(el, (e) => e.tag === "details" || /accordion|faq-item|toggle/.test(tokensOf(e)), 20).length,
    form: findAll(el, (e) => e.tag === "form", 1).length > 0,
    cards: findAll(el, (e) => RE.card.test(tokensOf(e)) && !/nav|menu/.test(tokensOf(e)), 30).length,
    imgFirst,
    centered: /center/.test(style.get("text-align") ?? "") || /text-center|centered|align-center|center/.test(tokensOf(el)),
  }
}

export function analyzeReference({ url, html, css }: AnalyzeInput): ReferenceAnalysis {
  const notes: string[] = []
  const warnings: string[] = []
  const tree = toTree(parseHtml(html) as unknown as P5Node)
  const body = find(tree.root, (e) => e.tag === "body") ?? tree.root
  const all = [...walk(body)]

  // Estilos inline viram regras com um seletor "tag.classe" (para casar com os padrões).
  const inlineRules: Rule[] = []
  for (const el of all) {
    const style = el.attrs.get("style")
    if (!style || inlineRules.length > 5000) continue
    const decls = new Map<string, string>()
    for (const part of style.split(";")) {
      const i = part.indexOf(":")
      if (i > 0) decls.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim())
    }
    if (decls.size) inlineRules.push({ selector: `${el.tag}.${(el.attrs.get("class") ?? "").trim().replace(/\s+/g, ".")}`.toLowerCase(), decls, inline: true })
  }
  const { rules, vars, keyframes } = collectRules([...tree.styles, ...css], inlineRules)
  const base = rules.filter((r) => !isHover(r.selector))

  // Estilo "computado" simplificado de um elemento: regras cujo seletor cita a tag, o id ou uma classe dele.
  const styleOf = (el: El): Map<string, string> => {
    const out = new Map<string, string>()
    const classes = (el.attrs.get("class") ?? "").split(/\s+/).filter((c) => c.length > 1).slice(0, 8)
    const id = el.attrs.get("id")
    const keys = [...classes.map((c) => `.${c.toLowerCase()}`), ...(id ? [`#${id.toLowerCase()}`] : [])]
    if (keys.length === 0) return out
    for (const r of base) {
      if (r.inline) continue
      const last = r.selector.split(",").map((s) => s.trim().split(/[\s>+~]+/).pop() ?? "")
      if (last.some((s) => keys.some((k) => s === k || s.startsWith(`${k}:`) || s.startsWith(`${k}.`) || s.endsWith(k)))) {
        for (const [p, v] of r.decls) out.set(p, resolveVars(v, vars))
      }
    }
    for (const [p, v] of inlineRules.find((r) => r.selector === `${el.tag}.${(el.attrs.get("class") ?? "").trim().replace(/\s+/g, ".")}`.toLowerCase())?.decls ?? []) out.set(p, v)
    return out
  }

  const visibleText = textOf(body, 4000)
  if (visibleText.length < 200 && tree.scripts.length >= 3) {
    warnings.push("Este site monta o conteúdo com JavaScript no navegador: só parte do estilo pôde ser lida (cores e fontes costumam vir certas; seções e animações, menos).")
  }

  // ---------------- Cores ----------------
  const pick = (selRe: RegExp, prop: (r: Rule) => string | null, filter: (r: Rule) => boolean = () => true) => {
    const c = new Counter<string>()
    for (const r of base) if (selRe.test(r.selector) && filter(r)) {
      const v = prop(r)
      if (v) c.add(v, r.inline ? 1 : 2)
    }
    return c
  }
  const varColor = (re: RegExp): string | null => {
    for (const [k, v] of vars) if (re.test(k)) {
      const c = colorsIn(resolveVars(v, vars))[0]
      if (c) return c
    }
    return null
  }

  const background = pick(RE.body, (r) => bgOf(r, vars)).top() ?? varColor(/^--(color-)?(bg|background|base-100|surface-0|page)$/) ?? "#ffffff"
  let text = pick(RE.body, (r) => colorsIn(decl(r, "color", vars))[0] ?? null).top() ?? varColor(/^--(color-)?(text|foreground|fg|body-color|base-content)$/)
  if (!text || contrastRatio(text, background) < 4.5) {
    const anyText = new Counter<string>()
    for (const r of base) for (const c of colorsIn(decl(r, "color", vars))) anyText.add(c)
    text = anyText.top((c) => contrastRatio(c, background) >= 7) ?? bestTextOn(background)
  }
  const dark = luminance(background) < 0.2

  const buttonBgs = pick(RE.button, (r) => bgOf(r, vars), (r) => !RE.nav.test(r.selector))
  const linkColors = pick(/(^|[\s,>])a([\s,.:#[>]|$)/, (r) => colorsIn(decl(r, "color", vars))[0] ?? null)
  const notBase = (c: string) => distance(c, background) > 40 && distance(c, text) > 40
  let primary =
    buttonBgs.top((c) => notBase(c) && isVivid(c)) ??
    varColor(/^--(color-)?(primary|brand|accent|main|theme)(-color|-500|-600)?$/) ??
    buttonBgs.top(notBase) ??
    linkColors.top((c) => notBase(c) && isVivid(c))
  const vivid = new Counter<string>()
  for (const r of base) {
    for (const p of ["color", "background-color", "background", "border-color", "fill", "border"]) {
      for (const c of colorsIn(decl(r, p, vars))) if (isVivid(c) && notBase(c)) vivid.add(c, RE.button.test(r.selector) ? 3 : 1)
    }
  }
  primary ??= vivid.top() ?? (dark ? "#f4f4f5" : "#111111")
  const accent = vivid.top((c) => distance(c, primary ?? "") > 70) ?? mixHex(primary, text, 0.7)

  const cardBgs = pick(RE.card, (r) => bgOf(r, vars))
  const surface = cardBgs.top((c) => distance(c, background) > 6 && distance(c, background) < 90 && distance(c, primary ?? "") > 40) ?? mixHex(text, background, dark ? 0.06 : 0.04)
  const sectionBgs = pick(RE.section, (r) => bgOf(r, vars))
  const secondary =
    sectionBgs.top((c) => distance(c, background) > 12 && distance(c, surface) > 12 && distance(c, primary ?? "") > 50 && !isVivid(c)) ?? mixHex(primary, background, 0.14)
  const mutedCounter = pick(RE.para, (r) => colorsIn(decl(r, "color", vars))[0] ?? null)
  const mutedText = mutedCounter.top((c) => distance(c, text ?? "") > 25 && contrastRatio(c, background) >= 3.2 && !isVivid(c)) ?? mixHex(text, background, 0.68)

  // ---------------- Fontes ----------------
  const googleFamilies: string[] = []
  for (const el of all) {
    if (el.tag === "link") {
      const href = el.attrs.get("href") ?? ""
      if (/fonts\.googleapis\.com/.test(href)) {
        for (const m of href.matchAll(/family=([^&:]+)/g)) googleFamilies.push(decodeURIComponent((m[1] ?? "").replace(/\+/g, " ")))
      }
    }
  }
  const fontCounter = (selRe: RegExp) => {
    const c = new Counter<string>()
    const stacks = new Map<string, string>()
    for (const r of base) {
      if (!selRe.test(r.selector)) continue
      let stack = decl(r, "font-family", vars)
      const short = decl(r, "font", vars)
      if (!stack && short) stack = /\d[\w.%]*\s+(?:\/\s*[\w.]+\s+)?(.+)$/.exec(short)?.[1]
      if (!stack) continue
      const name = primaryFamily(stack)
      if (!name) continue
      c.add(name, r.inline ? 1 : 3)
      stacks.set(name, stack)
    }
    const top = c.top()
    return top ? { name: top, stack: stacks.get(top) ?? "" } : null
  }
  const bodyFont =
    fontCounter(RE.body) ??
    fontCounter(RE.para) ??
    (() => {
      const v = varColorless(vars, /^--(font-)?(body|sans|base|text|default)(-font|-family)?$/)
      return v ? { name: primaryFamily(v) ?? "", stack: v } : null
    })() ??
    (googleFamilies[0] ? { name: fold(googleFamilies[0]), stack: googleFamilies[0] } : null)
  const headingFont =
    fontCounter(RE.heading) ??
    (() => {
      const v = varColorless(vars, /^--(font-)?(heading|display|title|headline|serif)(-font|-family)?$/)
      return v ? { name: primaryFamily(v) ?? "", stack: v } : null
    })() ??
    (googleFamilies[1] ? { name: fold(googleFamilies[1]), stack: googleFamilies[1] } : null) ??
    bodyFont
  const bodyMatch: FontMatch = bodyFont?.name ? matchFont(bodyFont.name, bodyFont.stack) : { id: "inter", original: "", exact: false }
  const headingMatch: FontMatch = headingFont?.name ? matchFont(headingFont.name, headingFont.stack) : bodyMatch

  const fontNote = (m: FontMatch, role: string) =>
    !m.original ? null : m.exact ? `${displayName(m.original)} ${role}` : `${displayName(m.original)} ${role} (usamos a ${displayName(m.id.replace(/-/g, " "))}, a mais parecida com licença livre)`
  const fontParts = [fontNote(headingMatch, "nos títulos"), headingMatch.original !== bodyMatch.original ? fontNote(bodyMatch, "no texto") : null].filter(Boolean)
  notes.push(fontParts.length ? `Fontes: ${fontParts.join("; ")}.` : "Fontes: não identificadas; usamos Inter.")

  // ---------------- Tipografia e forma ----------------
  const h1Sizes = base.filter((r) => RE.h1.test(r.selector)).map((r) => toPx(decl(r, "font-size", vars) ?? "")).filter((n): n is number => n !== null && n > 10)
  const h1 = h1Sizes.length ? Math.max(...h1Sizes) : null
  const scale: Theme["typography"]["scale"] = h1 === null ? "normal" : h1 >= 60 ? "large" : h1 <= 34 ? "compact" : "normal"
  const uppercaseHeadings = base.some((r) => RE.heading.test(r.selector) && /uppercase/.test(decl(r, "text-transform", vars) ?? ""))

  const radii = (selRe: RegExp, exclude?: RegExp) =>
    base
      .filter((r) => selRe.test(r.selector) && !(exclude?.test(r.selector) ?? false))
      .map((r) => {
        const v = decl(r, "border-radius", vars)
        if (!v) return null
        const first = v.trim().split(/\s+/)[0] ?? ""
        if (/^(50|100)%$/.test(first)) return 9999
        return toPx(first)
      })
      .filter((n): n is number => n !== null)
  const btnRadius = median(radii(RE.button))
  const cardRadius = median(radii(RE.card, RE.button))
  const shape = btnRadius === null ? "rounded" : btnRadius >= 30 ? "pill" : btnRadius <= 1 ? "square" : "rounded"
  const r0 = cardRadius ?? (btnRadius !== null && btnRadius < 30 ? btnRadius : null)
  const radius: Theme["radius"] = r0 === null ? (shape === "pill" ? "lg" : "md") : r0 <= 1 ? "none" : r0 <= 4 ? "sm" : r0 <= 10 ? "md" : r0 <= 20 ? "lg" : "full"

  const shadowsFound = base.filter((r) => (RE.card.test(r.selector) || RE.button.test(r.selector)) && /\d/.test(decl(r, "box-shadow", vars) ?? "") && !/^none/.test(decl(r, "box-shadow", vars) ?? ""))
  const blur = Math.max(0, ...shadowsFound.map((r) => Math.max(...[...(decl(r, "box-shadow", vars) ?? "").matchAll(/(-?[\d.]+)px/g)].map((m) => Math.abs(parseFloat(m[1] ?? "0"))))))
  const shadows: Theme["shadows"] = shadowsFound.length === 0 ? "none" : blur >= 28 ? "strong" : "soft"

  const pads = base
    .filter((r) => RE.section.test(r.selector) || RE.hero.test(r.selector))
    .flatMap((r) => [decl(r, "padding-top", vars), decl(r, "padding-bottom", vars), decl(r, "padding", vars)?.trim().split(/\s+/)[0], decl(r, "padding-block", vars)?.trim().split(/\s+/)[0]])
    .map((v) => (v ? toPx(v) : null))
    .filter((n): n is number => n !== null && n > 0 && n < 400)
  const pad = median(pads)
  const spacing: Theme["spacing"] = pad === null ? "normal" : pad >= 96 ? "relaxed" : pad <= 48 ? "compact" : "normal"

  const btnRules = base.filter((r) => RE.button.test(r.selector) && !RE.nav.test(r.selector))
  const outline = btnRules.filter((r) => /transparent|none/.test(decl(r, "background", vars) ?? decl(r, "background-color", vars) ?? "") && /\d/.test(decl(r, "border", vars) ?? decl(r, "border-width", vars) ?? "")).length
  const solid = btnRules.filter((r) => bgOf(r, vars) !== null).length
  const buttons: VisualReference["buttons"] = {
    shape,
    fill: outline > solid ? "outline" : "solid",
    text: btnRules.some((r) => /uppercase/.test(decl(r, "text-transform", vars) ?? "")) ? "uppercase" : "normal",
  }

  // ---------------- Estrutura ----------------
  const headerEl = find(body, (e) => e.tag === "header" || (RE.header.test(` ${tokensOf(e)}`) && e.tag !== "a" && e.tag !== "li" && e.tag !== "span"))
  const contentRoot = find(body, (e) => e.tag === "main") ?? body
  let sectionEls = findAll(contentRoot, (e) => e.tag === "section" && (e.parent === contentRoot || !findParent(e, (p) => p.tag === "section")), 40)
  if (sectionEls.length < 2) {
    sectionEls = contentRoot.children.filter((e) => e !== headerEl && e.tag !== "footer" && e.tag !== "header" && e.tag !== "nav" && textOf(e, 40).length > 0)
    if (sectionEls.length === 1 && sectionEls[0]) sectionEls = sectionEls[0].children.filter((e) => textOf(e, 40).length > 0)
  }
  sectionEls = sectionEls.filter((e) => !(headerEl && (e === headerEl || isInside(e, headerEl)))).slice(0, 30)
  const sections = sectionEls.map((e) => sectionInfo(e, styleOf))
  const heroEl = sections.find((s) => RE.hero.test(tokensOf(s.el))) ?? sections[0]
  const rest = sections.filter((s) => s !== heroEl)
  const byKind = (k: SectionKindGuess) => rest.find((s) => s.kind === k)

  // Abertura
  const heroVideo = Boolean(heroEl?.video)
  let hero: ReferencePlan["hero"]
  if (!heroEl) hero = "split"
  else if (heroEl.video) hero = "video"
  else if (heroEl.bgImage) hero = heroEl.centered ? "background-center" : "immersive"
  else if (heroEl.imgs > 0) hero = heroEl.centered && !heroEl.imgFirst ? "centered" : heroEl.imgFirst ? "split-reverse" : "split"
  else {
    const bg = bgOfEl(heroEl.el)
    hero = bg && distance(bg, primary) < 40 ? "banner" : "minimal"
  }

  // Menu
  const headerLinks = headerEl ? findAll(headerEl, (e) => e.tag === "a", 60).length : 0
  const burger = headerEl ? find(headerEl, (e) => /burger|hamburger|menu-toggle|nav-toggle|menu-button|mobile-menu-toggle|w-nav-button|navbar-toggler|menu-trigger|menu-icon/.test(tokensOf(e))) : null
  const headerStyle = headerEl ? styleOf(headerEl) : new Map<string, string>()
  const headerRules = base.filter((r) => RE.header.test(r.selector))
  const centeredMenu =
    headerRules.some((r) => /^(header|nav|\.header|\.navbar|\.site-header)\b/.test(r.selector.trim()) && /center/.test(decl(r, "justify-content", vars) ?? decl(r, "text-align", vars) ?? "")) ||
    (headerEl ? logoInMiddle(headerEl) : false)
  let header: HeaderVariant = burger && headerLinks <= 2 ? "compact" : centeredMenu ? "centered" : "classic"
  const transparentHeader =
    headerRules.some((r) => /absolute|fixed/.test(decl(r, "position", vars) ?? "") && /transparent|none/.test(decl(r, "background", vars) ?? decl(r, "background-color", vars) ?? "transparent")) ||
    /absolute|fixed/.test(headerStyle.get("position") ?? "") && !bgOf({ selector: "", decls: headerStyle, inline: true }, vars)
  const headerBg = (headerEl ? bgOfEl(headerEl) : null) ?? pick(RE.header, (r) => bgOf(r, vars)).top()
  // No tema, "light" = fundo do site, "dark" = cor do texto (invertido), "brand" = cor principal.
  const headerTone: Layout["header"] =
    headerBg && distance(headerBg, primary) < 40 ? "brand" : headerBg && distance(headerBg, text) < distance(headerBg, background) ? "dark" : "light"
  if (transparentHeader && (hero === "split" || hero === "minimal") && heroEl?.imgs) hero = "immersive"

  function bgOfEl(el: El): string | null {
    return bgOf({ selector: "", decls: styleOf(el), inline: true }, vars)
  }
  function logoInMiddle(h: El): boolean {
    // Logo entre dois grupos de links (menu dividido ao meio): conta como centralizado.
    const row = find(h, (e) => e.children.length >= 3 && e.children.some((c) => /logo|brand/.test(tokensOf(c)) || find(c, (d) => /logo|brand/.test(tokensOf(d))) !== null)) ?? h
    const idx = row.children.findIndex((c) => /logo|brand/.test(tokensOf(c)) || find(c, (d) => /logo|brand/.test(tokensOf(d))) !== null)
    if (idx <= 0 || idx >= row.children.length - 1) return false
    const linksBefore = row.children.slice(0, idx).some((c) => c.tag === "a" || find(c, (d) => d.tag === "a") !== null)
    const linksAfter = row.children.slice(idx + 1).some((c) => c.tag === "a" || find(c, (d) => d.tag === "a") !== null)
    return linksBefore && linksAfter
  }

  // Seções
  const aboutS = byKind("about")
  const about: ReferencePlan["about"] = !aboutS
    ? "image-left"
    : aboutS.bgImage
      ? "background"
      : aboutS.imgs > 0
        ? aboutS.imgFirst
          ? "image-left"
          : "image-right"
        : aboutS.cards >= 3
          ? "highlights"
          : "editorial"
  const featureVariant = (s: SectionInfo | undefined, fallback: ReferencePlan["services"]): ReferencePlan["services"] => {
    if (!s) return fallback
    const words = fold(textOf(s.el, 600))
    if (/\b0?1\b.*\b0?2\b.*\b0?3\b/.test(words) || /passo|etapa|step/.test(words)) return s.kind === "benefits" ? "steps" : "numbered"
    if (s.bgImage || (bgOfEl(s.el) && distance(bgOfEl(s.el) ?? "", primary) < 40)) return "band"
    if (s.cards >= 3) return s.centered ? "centered" : "cards"
    return s.centered ? "centered" : "list"
  }
  // Carrossel/slider dentro da seção de serviços ou diferenciais vira o modelo "carrossel".
  const SLIDER = /swiper|slick|carousel|splide|owl-|glide|embla|flickity|keen-slider/
  const sliderIn = (s: SectionInfo | undefined) => Boolean(s && findAll(s.el, (e) => SLIDER.test(tokensOf(e)), 1).length)
  let services = sliderIn(byKind("services")) ? "carousel" : featureVariant(byKind("services"), "cards")
  let benefits = sliderIn(byKind("benefits")) ? "carousel" : featureVariant(byKind("benefits"), "centered")
  const galleryS = byKind("gallery")
  const galleryTokens = galleryS ? fold(`${tokensOf(galleryS.el)} ${findAll(galleryS.el, () => true, 80).map(tokensOf).join(" ")}`) : ""
  const gallery: ReferencePlan["gallery"] = /masonry|columns/.test(galleryTokens) || base.some((r) => /column-count|columns/.test([...r.decls.keys()].join(" ")) && /galer|gallery|portfolio/.test(r.selector))
    ? "masonry"
    : /marquee|ticker|infinite|loop/.test(galleryTokens)
      ? "marquee"
      : /swiper|slick|carousel|slider|splide|owl|glide|embla/.test(galleryTokens)
      ? "carousel"
      : galleryS && galleryS.imgs >= 6
        ? "uniform"
        : "mosaic"
  const faqS = byKind("faq")
  const faq: ReferencePlan["faq"] = !faqS ? "accordion" : faqS.details >= 3 ? (faqS.el.children.length >= 2 && !faqS.centered ? "accordion-split" : "accordion") : faqS.cards >= 3 ? "cards" : "split"
  const ctaS = byKind("cta")
  const ctaBg = ctaS ? bgOfEl(ctaS.el) : null
  const cta: ReferencePlan["cta"] = !ctaS ? "centered" : ctaS.bgImage ? "background" : ctaBg && distance(ctaBg, background) > 40 ? (ctaS.centered ? "centered" : "split") : "minimal"
  const contactS = byKind("contact")
  const contact: ReferencePlan["contact"] = !contactS ? "split" : contactS.form ? "split" : contactS.cards >= 2 ? "cards" : contactS.centered ? "centered" : "minimal"

  const features: Layout["features"] = services === "list" ? "list" : services === "numbered" || services === "split" ? "rows" : "cards"
  const cardRules = base.filter((r) => RE.card.test(r.selector) && !RE.button.test(r.selector))
  const cards: Layout["cards"] =
    shadows !== "none" ? "elevated" : cardRules.some((r) => /\dpx\s+solid|solid\s+\d/.test(decl(r, "border", vars) ?? "")) ? "bordered" : cardBgs.top((c) => distance(c, primary) < 40) ? "filled" : "flat"
  const sectionBgSeq = sections.map((s) => bgOfEl(s.el) ?? background)
  const distinct = new Set(sectionBgSeq)
  const rhythm: Layout["rhythm"] = sectionBgSeq.some((c) => distance(c, primary) < 40) ? "contrast" : distinct.size >= 2 ? "alternate" : "uniform"
  const layout: Layout = {
    hero: layoutHeroFor(hero),
    about: about === "image-left" || about === "image-right" ? about : "text-only",
    features,
    cards,
    header: headerTone,
    headings: uppercaseHeadings ? "uppercase" : "normal",
    rhythm,
  }

  // ---------------- Movimento ----------------
  const entranceVotes = new Counter<Motion["entrance"]>()
  const vote = (name: string, weight = 1) => {
    const n = name.toLowerCase()
    if (/blur/.test(n)) entranceVotes.add("blur", weight)
    else if (/zoom|scale|flip|pop/.test(n)) entranceVotes.add("zoom", weight)
    else if (/(left|right)/.test(n)) entranceVotes.add("slide", weight)
    else if (/up|down|rise|reveal|slide|translatey|bottom|top/.test(n)) entranceVotes.add("rise", weight)
    else if (/fade|opacity|appear/.test(n)) entranceVotes.add("fade", weight)
  }
  const libs = new Set<string>()
  const scriptText = tree.scripts.join(" ").toLowerCase()
  const durations: number[] = []
  for (const [re, lib] of [
    [/\baos(\.min)?\.js|unpkg\.com\/aos|aos@/, "AOS"],
    [/gsap|scrolltrigger|greensock/, "GSAP"],
    [/lenis/, "Lenis"],
    [/locomotive-scroll/, "Locomotive Scroll"],
    [/swiper/, "Swiper"],
    [/slick/, "Slick"],
    [/rellax|jarallax|parallax/, "parallax"],
    [/wow(\.min)?\.js/, "WOW.js"],
    [/framer|framerusercontent/, "Framer"],
    [/webflow/, "Webflow"],
    [/elementor/, "Elementor"],
    [/wix|parastorage/, "Wix"],
    [/squarespace/, "Squarespace"],
    [/scrollreveal/, "ScrollReveal"],
    [/motion\.dev|framer-motion|motion@/, "Motion"],
  ] as const) {
    if (re.test(scriptText)) libs.add(lib)
  }
  let hasAnimate = false
  for (const el of all) {
    const aos = el.attrs.get("data-aos")
    if (aos) {
      vote(aos, 2)
      libs.add("AOS")
      durations.push(...msOf(`${el.attrs.get("data-aos-duration") ?? ""}ms`))
    }
    const cls = el.attrs.get("class") ?? ""
    for (const m of cls.matchAll(/animate__(\w+)|\b(fadeIn\w*|zoomIn\w*|slideIn\w*|fadeInUp|bounceIn\w*)\b/g)) {
      vote(m[1] ?? m[2] ?? "", 1)
      hasAnimate = true
    }
    if (/\bwow\b/.test(cls)) libs.add("WOW.js")
    const settings = el.attrs.get("data-settings")
    if (settings) {
      const anim = /"(?:_animation|animation)"\s*:\s*"(\w+)"/.exec(settings)?.[1]
      if (anim && anim !== "none") {
        vote(anim, 2)
        libs.add("Elementor")
      }
    }
    if (el.attrs.has("data-sr-id") || el.attrs.has("data-scroll")) vote("rise")
    const style = el.attrs.get("style") ?? ""
    if (/opacity:\s*0(\.0+)?\s*(;|$)/.test(style)) {
      if (/blur\(/.test(style)) vote("blur", 1)
      else if (/scale\(0?\.\d|scale3d\(0?\.\d/.test(style)) vote("zoom", 1)
      else if (/translate(3d|x)?\(\s*-?\d+(px|%)\s*,\s*0/.test(style) && !/translate3d\(0(px)?,/.test(style)) vote("slide", 1)
      else if (/translate/.test(style)) vote("rise", 1)
      else vote("fade", 0.5)
    }
    if (el.attrs.has("data-w-id")) libs.add("Webflow")
    if ([...el.attrs.keys()].some((k) => k.startsWith("data-framer"))) libs.add("Framer")
  }
  for (const r of rules) {
    const anim = decl(r, "animation", vars) ?? decl(r, "animation-name", vars)
    if (anim && !/none/.test(anim)) {
      for (const k of keyframes) if (anim.toLowerCase().includes(k)) vote(k, 0.5)
      durations.push(...msOf(anim))
    }
    const tr = decl(r, "transition", vars) ?? decl(r, "transition-duration", vars)
    if (tr) durations.push(...msOf(tr))
  }
  if (hasAnimate) libs.add("Animate.css")
  let entrance = entranceVotes.top()
  if (!entrance && (libs.has("GSAP") || libs.has("Framer") || libs.has("Webflow") || libs.has("ScrollReveal") || libs.has("Motion"))) entrance = "rise"
  const animationGuessed = !entrance
  entrance ??= "subtle"
  const d = median(durations)
  const speed: Motion["speed"] = d === null ? "normal" : d <= 300 ? "fast" : d >= 700 ? "slow" : "normal"

  const hoverVotes = new Counter<Motion["hover"]>()
  for (const r of rules) {
    if (!isHover(r.selector)) continue
    const target = RE.card.test(r.selector) || RE.button.test(r.selector) || /img|image|photo|thumb|gallery/.test(r.selector)
    if (!target) continue
    const t = decl(r, "transform", vars) ?? ""
    if (/scale\(1\.\d|scale3d\(1\.\d/.test(t)) hoverVotes.add("zoom")
    else if (/translatey\(-|translate\(0(px)?,\s*-|translate3d\(0(px)?,\s*-/.test(t.toLowerCase())) hoverVotes.add("lift")
    else if (/\d/.test(decl(r, "box-shadow", vars) ?? "")) hoverVotes.add("glow")
  }
  const hover = hoverVotes.top() ?? "none"

  const parallax =
    libs.has("parallax") ||
    base.some((r) => /fixed/.test(decl(r, "background-attachment", vars) ?? "")) ||
    all.some((e) => /parallax|jarallax|rellax/.test(tokensOf(e)) || e.attrs.has("data-parallax") || e.attrs.has("data-speed"))
  const kenBurns = keyframes.some((k) => /ken|zoom|scale/.test(k)) && base.some((r) => RE.hero.test(r.selector) && /ken|zoom|scale/.test(decl(r, "animation", vars) ?? decl(r, "animation-name", vars) ?? ""))
  const motion: Motion = { entrance, speed, hover, hero: heroVideo ? "none" : parallax ? "parallax" : kenBurns ? "ken-burns" : "none" }

  // ---------------- Estilo dos elementos (theme.look) ----------------
  const tokensAll = all.map(tokensOf).join(" ")
  const nonHeader = base.filter((r) => !RE.header.test(r.selector))
  const hardShadow = (v: string | undefined) => Boolean(v && /(^|,)\s*-?\d+px\s+-?\d+px\s+0(px)?\s+(0(px)?\s+)?(#|rgb|black|var)/i.test(v))
  const lookCardRules = nonHeader.filter((r) => RE.card.test(r.selector) && !isHover(r.selector))
  const buttonRules = nonHeader.filter((r) => RE.button.test(r.selector) && !isHover(r.selector))
  const blurRules = base.filter((r) => /blur\(/.test(decl(r, "backdrop-filter", vars) ?? decl(r, "-webkit-backdrop-filter", vars) ?? ""))
  // Menu flutuante: cabeçalho em pílula (raio grande) ou com vidro fosco afastado do topo.
  const headerRadius = Math.max(0, ...headerRules.map((r) => toPx(decl(r, "border-radius", vars) ?? "") ?? 0), toPx(headerStyle.get("border-radius") ?? "") ?? 0)
  if (header !== "compact" && headerRadius >= 20) header = "floating"
  else if (burger && headerLinks <= 2 && /fullscreen|full-screen|overlay|menu-overlay|offcanvas/.test(tokensAll)) header = "minimal"
  const eyebrowEls = all.filter((e) => /eyebrow|overline|kicker|tagline|pre-?title|subheading|section-label|badge|pill|chip/.test(tokensOf(e))).slice(0, 20)
  const eyebrowRules = base.filter((r) => /eyebrow|overline|kicker|tagline|pre-?title|subheading|section-label|badge|pill|chip/.test(r.selector))
  const eyebrow: Look["eyebrow"] = eyebrowRules.some((r) => (toPx(decl(r, "border-radius", vars) ?? "") ?? 0) >= 12 && Boolean(decl(r, "padding", vars) ?? decl(r, "padding-left", vars)))
    ? "pill"
    : eyebrowRules.some((r) => /::?before/.test(r.selector) && (toPx(decl(r, "height", vars) ?? "") ?? 9) <= 2 && (toPx(decl(r, "width", vars) ?? "") ?? 0) >= 12)
      ? "line"
      : eyebrowRules.some((r) => /::?before/.test(r.selector) && (decl(r, "border-radius", vars) ?? "").includes("50%"))
        ? "dot"
        : "none"
  const cardLook: Look["cards"] = lookCardRules.some((r) => hardShadow(decl(r, "box-shadow", vars)))
    ? "brutal"
    : blurRules.some((r) => RE.card.test(r.selector))
      ? "glass"
      : lookCardRules.some((r) => /gradient/.test(decl(r, "border-image", vars) ?? "") || (/gradient/.test(decl(r, "background", vars) ?? "") && /border-box/.test(decl(r, "background", vars) ?? "")))
        ? "gradient"
        : hover === "glow" && dark
          ? "neon"
          : lookCardRules.some((r) => (toPx((decl(r, "box-shadow", vars) ?? "").split(/\s+/)[2] ?? "") ?? 0) >= 30)
            ? "soft"
            : lookCardRules.some((r) => /transparent|none/.test(decl(r, "background", vars) ?? decl(r, "background-color", vars) ?? "") && /\d/.test(decl(r, "border", vars) ?? ""))
              ? "outline"
              : "theme"
  const buttonEls = all.filter((e) => (e.tag === "a" || e.tag === "button") && RE.button.test(tokensOf(e))).slice(0, 30)
  const buttonsWithIcon = buttonEls.filter((e) => find(e, (c) => c.tag === "svg" || c.tag === "i") !== null || /→|›|»/.test(textOf(e, 60))).length
  const buttonLook: Look["buttons"] = buttonRules.some((r) => hardShadow(decl(r, "box-shadow", vars)))
    ? "brutal"
    : buttonRules.some((r) => /underline/.test(decl(r, "text-decoration", vars) ?? "") || (Boolean(decl(r, "border-bottom", vars)) && /transparent|none/.test(decl(r, "background", vars) ?? decl(r, "background-color", vars) ?? "")))
      ? "underline"
      : hover === "glow"
        ? "glow"
        : buttonEls.length > 0 && buttonsWithIcon * 2 >= buttonEls.length
          ? "classic"
          : "plain"
  const headingRules = base.filter((r) => RE.heading.test(r.selector) || RE.h1.test(r.selector))
  const titles: Look["titles"] = headingRules.some((r) => /text/.test(decl(r, "background-clip", vars) ?? decl(r, "-webkit-background-clip", vars) ?? ""))
    ? "gradient"
    : headingRules.some((r) => /^-0?\.0[2-9]|^-0?\.1|^-[2-9]px|^-\d{2}px/.test((decl(r, "letter-spacing", vars) ?? "").trim()))
      ? "tight"
      : "normal"
  const texture: Look["background"] = /noise|grain/.test(tokensAll) || base.some((r) => /noise|grain/.test(decl(r, "background-image", vars) ?? decl(r, "background", vars) ?? ""))
    ? "grain"
    : base.some((r) => RE.hero.test(r.selector) && /radial-gradient/.test(decl(r, "background-image", vars) ?? decl(r, "background", vars) ?? ""))
      ? "glow"
      : "plain"
  const scrollFx: Look["scroll"] = base.some((r) => Boolean(decl(r, "animation-timeline", vars))) || libs.has("GSAP")
    ? "reveal"
    : motion.hero === "parallax" && /parallax|jarallax|rellax/.test(tokensAll)
      ? "parallax"
      : "none"
  const look: Look = {
    eyebrow: eyebrowEls.length === 0 && eyebrowRules.length === 0 ? "none" : eyebrow,
    cards: cardLook,
    buttons: buttonLook,
    titles,
    background: texture,
    scroll: scrollFx,
    progress: /scroll-progress|reading-progress|progress-bar|scroll-indicator/.test(tokensAll) ? "bar" : "none",
  }
  // Faixa de palavras em movimento e blocos fixos ao rolar.
  const marquee = /marquee|ticker|infinite-scroll|logo-loop|scrolling-text/.test(tokensAll) || keyframes.some((k) => /marquee|ticker|scroll-x|loop/.test(k))
  const ticker = marquee ? (dark ? "outline" : "text") : undefined
  const stickyBlocks = nonHeader.some((r) => /sticky/.test(decl(r, "position", vars) ?? ""))
  if (stickyBlocks) {
    if (services === "list" || services === "cards") services = "sticky"
    else if (benefits === "list" || benefits === "cards") benefits = "sticky"
  }
  if (cardLook === "brutal" && services === "cards") benefits = benefits === "centered" ? "cards" : benefits

  // ---------------- Notas ----------------
  const HERO_LABEL: Record<string, string> = {
    video: "vídeo de fundo",
    immersive: "foto de fundo em tela cheia",
    "background-center": "foto de fundo com texto centralizado",
    split: "texto ao lado da foto",
    "split-reverse": "foto ao lado do texto",
    centered: "texto centralizado com foto",
    banner: "faixa na cor da marca",
    minimal: "só texto, com título grande",
  }
  notes.push(`Abertura: ${HERO_LABEL[hero] ?? hero}.`)
  notes.push(
    `Menu: ${header === "compact" ? "recolhido (botão de menu)" : header === "centered" ? "centralizado" : "logo à esquerda e links à direita"}${transparentHeader ? ", transparente sobre a abertura" : ""}${headerTone === "dark" ? (dark ? ", claro" : ", escuro") : headerTone === "brand" ? ", na cor da marca" : ""}.`,
  )
  const ENTRANCE_LABEL: Record<Motion["entrance"], string> = {
    subtle: "subida curta e suave",
    fade: "surgir aos poucos",
    rise: "subida ao rolar",
    zoom: "zoom de entrada",
    blur: "desfoque que se ajusta",
    slide: "entrada pela lateral",
    none: "sem animação",
  }
  const SPEED_LABEL = { fast: "rápida", normal: "média", slow: "lenta" } as const
  notes.push(
    animationGuessed
      ? "Animações: não deu para identificar no código da página; usamos uma subida curta e suave (dá para trocar no editor)."
      : `Animações: ${ENTRANCE_LABEL[entrance]}, velocidade ${SPEED_LABEL[speed]}${[...libs].filter((l) => ["AOS", "GSAP", "WOW.js", "Animate.css", "ScrollReveal", "Motion"].includes(l)).length ? ` (o site usa ${[...libs].filter((l) => ["AOS", "GSAP", "WOW.js", "Animate.css", "ScrollReveal", "Motion"].includes(l)).join(", ")})` : ""}.`,
  )
  const HOVER_LABEL = { none: "sem efeito", lift: "cards e botões sobem", zoom: "zoom nas imagens", glow: "sombra ao passar o mouse" } as const
  const effects = [HOVER_LABEL[hover], motion.hero === "parallax" ? "parallax na abertura" : motion.hero === "ken-burns" ? "zoom lento na foto da abertura" : null].filter(Boolean)
  notes.push(`Efeitos: ${effects.join("; ")}.`)
  notes.push(
    `Botões: ${shape === "pill" ? "arredondados (pílula)" : shape === "square" ? "retos" : "cantos arredondados"}, ${buttons.fill === "outline" ? "só contorno" : "preenchidos"}${buttons.text === "uppercase" ? ", em maiúsculas" : ""}.`,
  )
  const extras = [
    look.eyebrow === "none" ? "rótulos sem traço" : look.eyebrow === "pill" ? "rótulos em etiqueta" : null,
    look.cards !== "theme" ? `cards ${({ glass: "de vidro", outline: "só contorno", brutal: "brutalistas", soft: "com sombra ampla", gradient: "com borda em degradê", neon: "com brilho" } as const)[look.cards]}` : null,
    header === "floating" ? "menu flutuante" : header === "minimal" ? "menu em tela cheia" : null,
    ticker ? "faixa de palavras em movimento" : null,
    services === "carousel" || gallery === "carousel" ? "carrossel" : null,
    services === "sticky" || benefits === "sticky" ? "título fixo ao rolar" : null,
    look.background === "grain" ? "textura granulada" : null,
  ].filter(Boolean)
  if (extras.length) notes.push(`Estilo: ${extras.join(", ")}.`)
  const present = {
    benefits: Boolean(byKind("benefits")) || sections.length === 0,
    gallery: Boolean(galleryS) || sections.length === 0,
    faq: Boolean(faqS) || sections.length === 0,
  }
  const sectionNames = [present.benefits ? "diferenciais/como funciona" : null, present.gallery ? "galeria" : null, present.faq ? "perguntas frequentes" : null].filter(Boolean)
  notes.push(`Seções: abertura, sobre, serviços${sectionNames.length ? `, ${sectionNames.join(", ")}` : ""}, chamada e contato.`)
  if (libs.has("Lenis") || libs.has("Locomotive Scroll")) notes.push("Rolagem suave do site de referência: o nosso usa a rolagem normal do navegador (mais leve e acessível).")
  const builder = ["Framer", "Webflow", "Elementor", "Wix", "Squarespace"].find((b) => libs.has(b))
  if (builder) notes.push(`Feito em ${builder}.`)

  const reference = visualReferenceSchema.parse({
    host: url.hostname.toLowerCase().replace(/^www\./, ""),
    colors: { background, surface, text, mutedText, primary, secondary, accent },
    heading: headingMatch.id,
    body: bodyMatch.id,
    scale,
    radius,
    shadows,
    spacing,
    layout,
    header,
    motion,
    buttons,
    look,
    ...(ticker ? { ticker } : {}),
    plan: { hero, about, services, benefits, gallery, faq, cta, contact },
    heroVideo,
    sections: present,
  } satisfies VisualReference)
  return { reference, notes, warnings }
}

function varColorless(vars: Map<string, string>, re: RegExp): string | null {
  for (const [k, v] of vars) if (re.test(k)) return resolveVars(v, vars)
  return null
}

function findParent(el: El, pred: (e: El) => boolean): El | null {
  let p = el.parent
  while (p) {
    if (pred(p)) return p
    p = p.parent
  }
  return null
}

function isInside(el: El, container: El): boolean {
  return findParent(el, (p) => p === container) !== null
}
