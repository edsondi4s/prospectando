import { z } from "zod"

/**
 * Tokens de design permitidos no SiteDocument (ADR-005). Estilos nunca são CSS
 * livre: cada propriedade aceita apenas valores deste catálogo, convertidos em
 * CSS pelo renderer.
 */

/** Fontes do catálogo curado auto-hospedado (ADR-012). */
export const FONT_IDS = [
  "inter",
  "dm-sans",
  "work-sans",
  "nunito",
  "poppins",
  "montserrat",
  "raleway",
  "lato",
  "open-sans",
  "source-sans-3",
  "playfair-display",
  "merriweather",
  "lora",
  "source-serif-4",
  "oswald",
] as const
export const fontIdSchema = z.enum(FONT_IDS)
export type FontId = z.infer<typeof fontIdSchema>

export const FONT_CATALOG: Record<FontId, { label: string; category: "sans" | "serif" | "display" }> = {
  inter: { label: "Inter", category: "sans" },
  "dm-sans": { label: "DM Sans", category: "sans" },
  "work-sans": { label: "Work Sans", category: "sans" },
  nunito: { label: "Nunito", category: "sans" },
  poppins: { label: "Poppins", category: "sans" },
  montserrat: { label: "Montserrat", category: "sans" },
  raleway: { label: "Raleway", category: "sans" },
  lato: { label: "Lato", category: "sans" },
  "open-sans": { label: "Open Sans", category: "sans" },
  "source-sans-3": { label: "Source Sans 3", category: "sans" },
  "playfair-display": { label: "Playfair Display", category: "serif" },
  merriweather: { label: "Merriweather", category: "serif" },
  lora: { label: "Lora", category: "serif" },
  "source-serif-4": { label: "Source Serif 4", category: "serif" },
  oswald: { label: "Oswald", category: "display" },
}

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Cor deve estar no formato #RRGGBB.")
  .transform((v) => v.toLowerCase())

/** Papéis de cor do tema. Componentes referenciam papéis, nunca valores. */
export const COLOR_ROLES = [
  "background",
  "surface",
  "text",
  "mutedText",
  "primary",
  "onPrimary",
  "secondary",
  "onSecondary",
  "accent",
  "border",
] as const
export type ColorRole = (typeof COLOR_ROLES)[number]
export const colorRoleSchema = z.enum(COLOR_ROLES)

export const paletteSchema = z.object(
  Object.fromEntries(COLOR_ROLES.map((r) => [r, hexColorSchema])) as Record<ColorRole, typeof hexColorSchema>,
)
export type Palette = z.infer<typeof paletteSchema>

export const SPACE = ["0", "1", "2", "3", "4", "6", "8", "12", "16", "24"] as const
export const spaceSchema = z.enum(SPACE)
export type Space = z.infer<typeof spaceSchema>

export const RADIUS = ["none", "sm", "md", "lg", "full"] as const
export const radiusSchema = z.enum(RADIUS)

export const SHADOW = ["none", "soft", "strong"] as const
export const shadowSchema = z.enum(SHADOW)

export const FONT_SIZE = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl"] as const
export const fontSizeSchema = z.enum(FONT_SIZE)

export const FONT_WEIGHT = ["regular", "medium", "semibold", "bold"] as const
export const fontWeightSchema = z.enum(FONT_WEIGHT)

export const MAX_WIDTH = ["sm", "md", "lg", "xl", "full"] as const
export const maxWidthSchema = z.enum(MAX_WIDTH)

export const BREAKPOINTS = ["base", "md", "lg"] as const
export type Breakpoint = (typeof BREAKPOINTS)[number]

/**
 * Variações de layout escolhidas na identidade visual. Opcional: documentos
 * antigos (sem `layout`) usam LAYOUT_DEFAULTS.
 */
export const LAYOUT_OPTIONS = {
  /**
   * split: texto + imagem lado a lado; split-reverse: imagem primeiro; centered: texto centralizado com imagem larga abaixo;
   * banner: faixa na cor principal, sem imagem; immersive: foto ou vídeo em tela cheia com o texto por cima (sem mídia, vira centered).
   */
  hero: ["split", "split-reverse", "centered", "banner", "immersive"],
  /** Seção "sobre": imagem à esquerda, à direita ou só texto em coluna estreita. */
  about: ["image-left", "image-right", "text-only"],
  /** Serviços e diferenciais: cards em grade, lista em duas colunas ou linhas com ícone. */
  features: ["cards", "list", "rows"],
  /** Aparência dos cards: borda, sombra, sem borda (só fundo) ou preenchidos na cor principal. */
  cards: ["bordered", "elevated", "flat", "filled"],
  /** Cabeçalho: claro (fundo do site), escuro (cor do texto) ou na cor principal. */
  header: ["light", "dark", "brand"],
  /** Títulos em caixa normal ou em maiúsculas com espaçamento (CSS, o texto não muda). */
  headings: ["normal", "uppercase"],
  /** Fundos das seções: alternando fundo/superfície, todos iguais, ou com abertura e chamada na cor principal. */
  rhythm: ["alternate", "uniform", "contrast"],
} as const

export type LayoutKey = keyof typeof LAYOUT_OPTIONS
export const layoutSchema = z
  .object({
    hero: z.enum(LAYOUT_OPTIONS.hero),
    about: z.enum(LAYOUT_OPTIONS.about),
    features: z.enum(LAYOUT_OPTIONS.features),
    cards: z.enum(LAYOUT_OPTIONS.cards),
    header: z.enum(LAYOUT_OPTIONS.header),
    headings: z.enum(LAYOUT_OPTIONS.headings),
    rhythm: z.enum(LAYOUT_OPTIONS.rhythm),
  })
  .strict()
export type Layout = z.infer<typeof layoutSchema>

export const LAYOUT_DEFAULTS: Layout = {
  hero: "split",
  about: "image-left",
  features: "cards",
  cards: "bordered",
  header: "light",
  headings: "normal",
  rhythm: "alternate",
}

export const themeSchema = z.object({
  colors: paletteSchema,
  typography: z.object({
    heading: fontIdSchema,
    body: fontIdSchema,
    scale: z.enum(["compact", "normal", "large"]),
  }),
  radius: radiusSchema,
  spacing: z.enum(["compact", "normal", "relaxed"]),
  shadows: shadowSchema,
  layout: layoutSchema.optional(),
})
export type Theme = z.infer<typeof themeSchema>
