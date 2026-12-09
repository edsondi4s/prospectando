import { z } from "zod"
import { loaderSchema } from "./loader"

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
  // Ampliação para a referência visual (todas de licença aberta, SIL OFL).
  "manrope",
  "plus-jakarta-sans",
  "space-grotesk",
  "outfit",
  "sora",
  "figtree",
  "archivo",
  "cormorant-garamond",
  "fraunces",
  "libre-baskerville",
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
  manrope: { label: "Manrope", category: "sans" },
  "plus-jakarta-sans": { label: "Plus Jakarta Sans", category: "sans" },
  "space-grotesk": { label: "Space Grotesk", category: "sans" },
  outfit: { label: "Outfit", category: "sans" },
  sora: { label: "Sora", category: "sans" },
  figtree: { label: "Figtree", category: "sans" },
  archivo: { label: "Archivo", category: "sans" },
  "cormorant-garamond": { label: "Cormorant Garamond", category: "serif" },
  fraunces: { label: "Fraunces", category: "serif" },
  "libre-baskerville": { label: "Libre Baskerville", category: "serif" },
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

/**
 * Movimento do site inteiro (opcional; sem ele, a animação original: subida
 * curta ao rolar). Aplicado pelo CSS do renderer sobre as animações dos nós,
 * sempre respeitando "prefers-reduced-motion".
 */
export const MOTION_OPTIONS = {
  /** Como os blocos entram ao rolar. */
  entrance: ["subtle", "fade", "rise", "zoom", "blur", "slide", "none"],
  /** Duração das transições. */
  speed: ["fast", "normal", "slow"],
  /** Efeito em cards, imagens e botões ao passar o mouse. */
  hover: ["none", "lift", "zoom", "glow"],
  /** Efeito na foto da abertura. */
  hero: ["none", "ken-burns", "parallax"],
} as const
export const motionSchema = z
  .object({
    entrance: z.enum(MOTION_OPTIONS.entrance),
    speed: z.enum(MOTION_OPTIONS.speed),
    hover: z.enum(MOTION_OPTIONS.hover),
    hero: z.enum(MOTION_OPTIONS.hero),
  })
  .strict()
export type Motion = z.infer<typeof motionSchema>
export const MOTION_DEFAULTS: Motion = { entrance: "subtle", speed: "normal", hover: "lift", hero: "ken-burns" }

/** Botões (opcional; sem ele, o formato acompanha o raio do tema e o fundo é sólido). */
export const BUTTON_OPTIONS = {
  shape: ["square", "rounded", "pill"],
  fill: ["solid", "outline"],
  /** Texto dos botões em maiúsculas com espaçamento. */
  text: ["normal", "uppercase"],
} as const
export const buttonsSchema = z
  .object({
    shape: z.enum(BUTTON_OPTIONS.shape),
    fill: z.enum(BUTTON_OPTIONS.fill),
    text: z.enum(BUTTON_OPTIONS.text),
  })
  .strict()
export type Buttons = z.infer<typeof buttonsSchema>

/**
 * Estilo visual do site inteiro (opcional; sem ele, o visual original). Muda a
 * cara dos elementos sem mudar o conteúdo: rótulos acima dos títulos, cards,
 * botões, títulos, textura de fundo e efeitos de rolagem. Aplicado pelo CSS do
 * renderer; os efeitos respeitam "prefers-reduced-motion".
 */
export const LOOK_OPTIONS = {
  /** Rótulo acima dos títulos: traço, nenhum, etiqueta, ponto, barra inclinada ou barra vertical. */
  eyebrow: ["line", "none", "pill", "dot", "slash", "bar"],
  /** Cards: os do layout (tema), vidro, contorno, brutalista, suave, borda em degradê ou neon. */
  cards: ["theme", "glass", "outline", "brutal", "soft", "gradient", "neon"],
  /** Botões: clássico (seta), sem seta, seta em círculo, brilho, brutalista, sublinhado ou reflexo. */
  buttons: ["classic", "plain", "arrow-circle", "glow", "brutal", "underline", "shine"],
  /** Títulos: normal, em degradê com a cor da marca ou compactos (letras próximas). */
  titles: ["normal", "gradient", "tight"],
  /** Textura de fundo: nenhuma, granulado, grade, pontos ou brilho na abertura. */
  background: ["plain", "grain", "grid", "dots", "glow"],
  /** Efeito ao rolar: nenhum, zoom nas fotos, parallax nas fotos, revelar blocos ou inclinar cards. */
  scroll: ["none", "zoom", "parallax", "reveal", "tilt"],
  /** Barra de progresso de leitura no topo. */
  progress: ["none", "bar"],
  /** Liquid glass (vidro com reflexo e refração) no menu e nos elementos transparentes. */
  glass: ["none", "liquid"],
  /** Formato das fotos ao lado do texto (abertura e "sobre"): do tema ou em arco. */
  media: ["theme", "arch"],
} as const
export const lookSchema = z
  .object({
    eyebrow: z.enum(LOOK_OPTIONS.eyebrow),
    cards: z.enum(LOOK_OPTIONS.cards),
    buttons: z.enum(LOOK_OPTIONS.buttons),
    titles: z.enum(LOOK_OPTIONS.titles),
    background: z.enum(LOOK_OPTIONS.background),
    scroll: z.enum(LOOK_OPTIONS.scroll),
    progress: z.enum(LOOK_OPTIONS.progress),
    /** Opcional: documentos antigos não têm. */
    glass: z.enum(LOOK_OPTIONS.glass).optional(),
    media: z.enum(LOOK_OPTIONS.media).optional(),
  })
  .strict()
export type Look = z.infer<typeof lookSchema>
export const LOOK_DEFAULTS: Look = {
  eyebrow: "line",
  cards: "theme",
  buttons: "classic",
  titles: "normal",
  background: "plain",
  scroll: "none",
  progress: "none",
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
  motion: motionSchema.optional(),
  buttons: buttonsSchema.optional(),
  look: lookSchema.optional(),
  loader: loaderSchema.optional(),
})
export type Theme = z.infer<typeof themeSchema>
