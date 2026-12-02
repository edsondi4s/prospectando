import type { Palette } from "./tokens"

/** Luminância relativa (WCAG 2.x). */
export function relativeLuminance(hex: string): number {
  const v = hex.replace("#", "")
  const channels = [0, 2, 4].map((i) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const [r = 0, g = 0, b = 0] = channels
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razão de contraste WCAG entre duas cores (1–21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Entre preto quase puro e branco, o que mais contrasta com o fundo. */
export function bestTextOn(background: string): "#111111" | "#ffffff" {
  return contrastRatio("#111111", background) >= contrastRatio("#ffffff", background) ? "#111111" : "#ffffff"
}

function mix(hex: string, target: string, amount: number): string {
  const a = hex.replace("#", "")
  const b = target.replace("#", "")
  const out = [0, 2, 4].map((i) => {
    const x = parseInt(a.slice(i, i + 2), 16)
    const y = parseInt(b.slice(i, i + 2), 16)
    return Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, "0")
  })
  return `#${out.join("")}`
}

/**
 * Escurece/clareia `fg` em direção ao preto/branco até atingir `min` sobre `bg`.
 * Mantém o matiz o máximo possível; retorna o melhor texto neutro se não houver solução.
 */
export function ensureContrast(fg: string, bg: string, min: number): string {
  if (contrastRatio(fg, bg) >= min) return fg
  const target = bestTextOn(bg) === "#ffffff" ? "#ffffff" : "#000000"
  for (let step = 1; step <= 20; step++) {
    const candidate = mix(fg, target, step / 20)
    if (contrastRatio(candidate, bg) >= min) return candidate
  }
  return bestTextOn(bg)
}

export interface ContrastIssue {
  pair: [keyof Palette, keyof Palette]
  ratio: number
  min: number
}

/** Pares de cor que o renderer usa juntos e o contraste mínimo exigido (AA). */
export const REQUIRED_PAIRS: { fg: keyof Palette; bg: keyof Palette; min: number }[] = [
  { fg: "text", bg: "background", min: 4.5 },
  { fg: "text", bg: "surface", min: 4.5 },
  { fg: "mutedText", bg: "background", min: 4.5 },
  { fg: "mutedText", bg: "surface", min: 4.5 },
  { fg: "onPrimary", bg: "primary", min: 4.5 },
  { fg: "onSecondary", bg: "secondary", min: 4.5 },
  { fg: "primary", bg: "background", min: 3 },
]

export function paletteContrastIssues(p: Palette): ContrastIssue[] {
  return REQUIRED_PAIRS.flatMap(({ fg, bg, min }) => {
    const ratio = contrastRatio(p[fg], p[bg])
    return ratio < min ? [{ pair: [fg, bg] as [keyof Palette, keyof Palette], ratio, min }] : []
  })
}

/**
 * Corrige a paleta para cumprir os contrastes exigidos (determinístico).
 * Ajusta apenas as cores de primeiro plano; fundos escolhidos pela marca ficam.
 */
export function enforcePaletteContrast(p: Palette): Palette {
  const out = { ...p }
  for (const { fg, bg, min } of REQUIRED_PAIRS) {
    out[fg] = ensureContrast(out[fg], out[bg], min)
  }
  // Ajustes de primary podem afetar onPrimary; revalida o par mais sensível.
  out.onPrimary = ensureContrast(out.onPrimary, out.primary, 4.5)
  return out
}
