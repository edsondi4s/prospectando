/** Leitura de cores CSS (hex, rgb, hsl, oklch e nomes básicos) para #rrggbb. */

export interface Rgb {
  r: number
  g: number
  b: number
}

const NAMED: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  blue: "#0000ff",
  green: "#008000",
  gray: "#808080",
  grey: "#808080",
  navy: "#000080",
  orange: "#ffa500",
  gold: "#ffd700",
  purple: "#800080",
  teal: "#008080",
  maroon: "#800000",
  whitesmoke: "#f5f5f5",
  ivory: "#fffff0",
  beige: "#f5f5dc",
}

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
export const toHex = ({ r, g, b }: Rgb) => `#${[r, g, b].map((c) => clamp255(c).toString(16).padStart(2, "0")).join("")}`

export function hexToRgb(hex: string): Rgb {
  return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) }
}

function num(part: string, scale255 = true): number {
  const p = part.trim()
  if (p.endsWith("%")) return (parseFloat(p) / 100) * (scale255 ? 255 : 1)
  return parseFloat(p)
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 }
}

function oklchToRgb(L: number, C: number, H: number): Rgb {
  const a = C * Math.cos((H * Math.PI) / 180)
  const b = C * Math.sin((H * Math.PI) / 180)
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
  const gamma = (x: number) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055)
  return { r: gamma(lin[0] ?? 0), g: gamma(lin[1] ?? 0), b: gamma(lin[2] ?? 0) }
}

/** Cor opaca em #rrggbb, ou null (transparente, semitransparente, inválida ou dinâmica). */
export function parseColor(raw: string): string | null {
  const v = raw.trim().toLowerCase().replace(/\s*!important$/, "")
  if (NAMED[v]) return NAMED[v]
  let m = /^#([0-9a-f]{3,8})$/.exec(v)
  if (m) {
    const h = m[1] ?? ""
    if (h.length === 3 || h.length === 4) {
      if (h.length === 4 && parseInt(h[3] ?? "f", 16) < 8) return null
      return `#${[...h.slice(0, 3)].map((c) => c + c).join("")}`
    }
    if (h.length === 6) return `#${h}`
    if (h.length === 8) return parseInt(h.slice(6), 16) < 128 ? null : `#${h.slice(0, 6)}`
    return null
  }
  m = /^(rgba?|hsla?|oklch)\(([^)]+)\)$/.exec(v)
  if (!m) return null
  const fn = m[1] ?? ""
  const parts = (m[2] ?? "").split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3 || parts.some((p) => p.includes("var(") || p === "none" || p === "from")) return null
  const alpha = parts[3] !== undefined ? num(parts[3], false) : 1
  if (!(alpha >= 0.5)) return null
  const [p0 = "0", p1 = "0", p2 = "0"] = parts
  if (fn.startsWith("rgb")) return toHex({ r: num(p0), g: num(p1), b: num(p2) })
  if (fn.startsWith("hsl")) return toHex(hslToRgb(parseFloat(p0), num(p1, false) / (p1.endsWith("%") ? 1 : 100), num(p2, false) / (p2.endsWith("%") ? 1 : 100)))
  const L = p0.endsWith("%") ? parseFloat(p0) / 100 : parseFloat(p0)
  const C = p1.endsWith("%") ? (parseFloat(p1) / 100) * 0.4 : parseFloat(p1)
  return toHex(oklchToRgb(L, C, parseFloat(p2)))
}

/** Luminância relativa (WCAG). */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** Saturação (0 a 1) no modelo HSL; cinzas ficam perto de 0. */
export function saturation(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const max = Math.max(r, g, b) / 255
  const min = Math.min(r, g, b) / 255
  const l = (max + min) / 2
  if (max === min) return 0
  return l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min)
}

export function distance(a: string, b: string): number {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b)
}

export const isVivid = (hex: string) => {
  const l = luminance(hex)
  return saturation(hex) >= 0.28 && l > 0.02 && l < 0.85
}
