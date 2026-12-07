import type { HeaderVariant } from "./node"
import type { SectionVariant } from "./section-content"
import type { Buttons, FontId, Layout, Look, Motion, Palette, Theme } from "./tokens"

/**
 * Modelos visuais do "site com modelo pronto". Cada modelo premium define
 * paleta, tipografia, raio, sombras, respiro e o modelo de cada seção. Os
 * tokens foram extraídos de design systems públicos do DesignMD (proporções
 * de cor, pares serifa/sem serifa, escala de raio e de sombra) e adaptados
 * para fontes e cores próprias: nenhum modelo copia marca, logotipo ou nome
 * de empresa. O texto vem sempre dos dados reais do lead e do segmento.
 *
 * "essencial" mantém o comportamento original: paleta e layout do segmento.
 */

export interface ThemeSeed {
  colors: Omit<Palette, "border" | "onPrimary" | "onSecondary"> & Partial<Palette>
  heading: FontId
  body: FontId
  radius: Theme["radius"]
  shadows: Theme["shadows"]
  spacing?: Theme["spacing"]
}

/** Modelo da seção com e sem foto disponível (sem foto não sobra espaço vazio). */
type WithFallback<K extends "hero" | "about" | "cta"> = readonly [withMedia: SectionVariant<K>, withoutMedia: SectionVariant<K>]

export interface StarterTemplatePlan {
  hero: WithFallback<"hero">
  /** Usa o vídeo de fundo quando o banco de mídia encontrar um. */
  heroVideo: boolean
  about: WithFallback<"about">
  services: SectionVariant<"services">
  benefits: SectionVariant<"benefits">
  gallery: SectionVariant<"gallery">
  faq: SectionVariant<"faq">
  cta: WithFallback<"cta">
  contact: SectionVariant<"contact">
}

export interface StarterTemplate {
  id: string
  label: string
  description: string
  /** Palavras-chave do estilo, para o cartão de escolha. */
  tags: readonly string[]
  /** null: paleta e layout do segmento do lead (modelo essencial). */
  seed: ThemeSeed | null
  scale: Theme["typography"]["scale"]
  layout: Omit<Layout, "headings"> | null
  /** null: só as seções básicas (abertura, sobre, serviços, chamada, contato). */
  plan: StarterTemplatePlan | null
  /** Disposição do menu (padrão: clássico). */
  header?: HeaderVariant
  /** Estilo visual: rótulos, cards, botões, títulos, textura e efeitos de rolagem. */
  look?: Look
  motion?: Motion
  buttons?: Buttons
  /** Faixa animada (ticker) logo após a abertura, com os serviços. */
  ticker?: SectionVariant<"ticker">
}

export const STARTER_TEMPLATES = [
  {
    id: "essencial",
    label: "Essencial",
    description: "Cores e layout do segmento do lead, com as seções básicas. Bom ponto de partida para editar.",
    tags: ["Segmento", "Básico"],
    seed: null,
    scale: "normal",
    layout: null,
    plan: null,
  },
  {
    id: "editorial",
    label: "Editorial",
    description: "Fundo creme, títulos com serifa e muito respiro. Elegante e confiável, estilo revista.",
    tags: ["Serifa", "Claro", "Sofisticado"],
    seed: {
      colors: {
        background: "#faf9f5",
        surface: "#f0eee6",
        text: "#141413",
        mutedText: "#5e5d59",
        primary: "#a3482a",
        onPrimary: "#ffffff",
        secondary: "#e3dacc",
        onSecondary: "#141413",
        accent: "#788c5d",
        border: "#d9d5ca",
      },
      heading: "source-serif-4",
      body: "dm-sans",
      radius: "md",
      shadows: "none",
      spacing: "relaxed",
    },
    scale: "large",
    layout: { hero: "split", about: "image-right", features: "rows", cards: "bordered", header: "light", rhythm: "alternate" },
    plan: {
      hero: ["split", "minimal"],
      heroVideo: false,
      about: ["image-right", "editorial"],
      services: "numbered",
      benefits: "steps",
      gallery: "featured",
      faq: "accordion-split",
      cta: ["card", "card"],
      contact: "split",
    },
  },
  {
    id: "minimal",
    label: "Minimal",
    description: "Branco quente, preto puro e cantos arredondados. Limpo, moderno e com foco na foto.",
    tags: ["Minimalista", "Claro", "Moderno"],
    seed: {
      colors: {
        background: "#fdfcfc",
        surface: "#f5f3f1",
        text: "#000000",
        mutedText: "#59544f",
        primary: "#000000",
        onPrimary: "#ffffff",
        secondary: "#ebe9e7",
        onSecondary: "#000000",
        accent: "#a59f97",
        border: "#e5e5e5",
      },
      heading: "lora",
      body: "inter",
      radius: "lg",
      shadows: "soft",
      spacing: "relaxed",
    },
    scale: "large",
    layout: { hero: "centered", about: "image-left", features: "cards", cards: "flat", header: "light", rhythm: "uniform" },
    plan: {
      hero: ["background-center", "minimal"],
      heroVideo: true,
      about: ["image-top", "text-only"],
      services: "centered",
      benefits: "rows",
      gallery: "masonry",
      faq: "accordion",
      cta: ["minimal", "minimal"],
      contact: "centered",
    },
  },
  {
    id: "vibrante",
    label: "Vibrante",
    description: "Verde profundo com verde-limão, títulos fortes e blocos de cor. Energia e confiança.",
    tags: ["Colorido", "Ousado", "Jovem"],
    seed: {
      colors: {
        background: "#ffffff",
        surface: "#f2f7ec",
        text: "#0e0f0c",
        mutedText: "#454745",
        primary: "#163300",
        onPrimary: "#9fe870",
        secondary: "#9fe870",
        onSecondary: "#163300",
        accent: "#9fe870",
        border: "#dde6d3",
      },
      heading: "montserrat",
      body: "inter",
      radius: "lg",
      shadows: "none",
    },
    scale: "large",
    layout: { hero: "split", about: "image-left", features: "cards", cards: "bordered", header: "light", rhythm: "contrast" },
    plan: {
      hero: ["panel", "banner"],
      heroVideo: false,
      about: ["image-left", "editorial"],
      services: "cards",
      benefits: "band",
      gallery: "uniform",
      faq: "cards",
      cta: ["split", "split"],
      contact: "cards",
    },
  },
  {
    id: "noturno",
    label: "Noturno",
    description: "Tema escuro com azul-violeta, linhas finas e vídeo de fundo. Premium e tecnológico.",
    tags: ["Escuro", "Premium", "Vídeo"],
    seed: {
      colors: {
        background: "#08090a",
        surface: "#111214",
        text: "#f7f8f8",
        mutedText: "#8a8f98",
        primary: "#8b93ef",
        onPrimary: "#08090a",
        secondary: "#1c1d21",
        onSecondary: "#f7f8f8",
        accent: "#00ba7c",
        border: "#26282d",
      },
      heading: "inter",
      body: "inter",
      radius: "md",
      shadows: "none",
    },
    scale: "large",
    layout: { hero: "immersive", about: "image-left", features: "cards", cards: "bordered", header: "light", rhythm: "uniform" },
    plan: {
      hero: ["immersive", "minimal"],
      heroVideo: true,
      about: ["overlap", "editorial"],
      services: "split",
      benefits: "numbered",
      gallery: "wide",
      faq: "accordion",
      cta: ["background", "centered"],
      contact: "split",
    },
  },
  {
    id: "corporativo",
    label: "Corporativo",
    description: "Branco, azul-marinho e violeta com sombras profundas. Profissional e direto ao ponto.",
    tags: ["Profissional", "Claro", "Sombras"],
    seed: {
      colors: {
        background: "#ffffff",
        surface: "#f6f9fc",
        text: "#0a2540",
        mutedText: "#425466",
        primary: "#533afd",
        onPrimary: "#ffffff",
        secondary: "#e5edf5",
        onSecondary: "#0a2540",
        accent: "#0073e6",
        border: "#e5edf5",
      },
      heading: "dm-sans",
      body: "source-sans-3",
      radius: "md",
      shadows: "strong",
    },
    scale: "normal",
    layout: { hero: "split-reverse", about: "image-right", features: "cards", cards: "elevated", header: "light", rhythm: "alternate" },
    plan: {
      hero: ["overlap", "banner"],
      heroVideo: false,
      about: ["image-right", "editorial"],
      services: "cards",
      benefits: "steps",
      gallery: "split",
      faq: "accordion",
      cta: ["centered", "centered"],
      contact: "split",
    },
  },
  {
    id: "acolhedor",
    label: "Acolhedor",
    description: "Verde-petróleo com amarelo e serifa clássica. Caloroso, próximo e com personalidade.",
    tags: ["Serifa", "Caloroso", "Clássico"],
    seed: {
      colors: {
        background: "#ffffff",
        surface: "#f6f6f4",
        text: "#231e15",
        mutedText: "#575757",
        primary: "#004e56",
        onPrimary: "#ffffff",
        secondary: "#ffe01b",
        onSecondary: "#231e15",
        accent: "#ffe01b",
        border: "#dbd9d2",
      },
      heading: "merriweather",
      body: "work-sans",
      radius: "lg",
      shadows: "soft",
    },
    scale: "normal",
    layout: { hero: "split", about: "image-left", features: "list", cards: "elevated", header: "brand", rhythm: "alternate" },
    plan: {
      hero: ["split", "banner"],
      heroVideo: false,
      about: ["background", "editorial"],
      services: "list",
      benefits: "centered",
      gallery: "mosaic",
      faq: "split",
      cta: ["background", "centered"],
      contact: "cards",
    },
  },
  {
    id: "neon",
    label: "Neon",
    description: "Fundo quase preto com verde-limão, menu centralizado, botões em pílula com brilho e faixa animada.",
    tags: ["Escuro", "Ousado", "Animado"],
    seed: {
      colors: {
        background: "#0b0b0c",
        surface: "#141416",
        text: "#f4f4f2",
        mutedText: "#9a9a96",
        primary: "#d4ff3f",
        onPrimary: "#0b0b0c",
        secondary: "#1d1d20",
        onSecondary: "#f4f4f2",
        accent: "#d4ff3f",
        border: "#2a2a2e",
      },
      heading: "space-grotesk",
      body: "manrope",
      radius: "lg",
      shadows: "none",
    },
    scale: "large",
    layout: { hero: "immersive", about: "image-right", features: "cards", cards: "bordered", header: "light", rhythm: "uniform" },
    plan: {
      hero: ["background-center", "minimal"],
      heroVideo: true,
      about: ["image-right", "editorial"],
      services: "carousel",
      benefits: "stacked",
      gallery: "marquee",
      faq: "accordion-split",
      cta: ["background", "centered"],
      contact: "split",
    },
    header: "centered",
    look: { eyebrow: "pill", cards: "neon", buttons: "glow", titles: "tight", background: "grain", scroll: "zoom", progress: "bar" },
    motion: { entrance: "blur", speed: "normal", hover: "glow", hero: "parallax" },
    buttons: { shape: "pill", fill: "outline", text: "uppercase" },
    ticker: "outline",
  },
  {
    id: "brutalista",
    label: "Brutalista",
    description: "Amarelo forte, bordas pretas grossas e sombras duras. Direto, jovem e impossível de ignorar.",
    tags: ["Ousado", "Claro", "Jovem"],
    seed: {
      colors: {
        background: "#fffdf5",
        surface: "#ffe94d",
        text: "#111111",
        mutedText: "#3d3d3d",
        primary: "#111111",
        onPrimary: "#ffe94d",
        secondary: "#ff6b4a",
        onSecondary: "#111111",
        accent: "#ff6b4a",
        border: "#111111",
      },
      heading: "archivo",
      body: "space-grotesk",
      radius: "sm",
      shadows: "none",
    },
    scale: "large",
    layout: { hero: "split", about: "image-left", features: "cards", cards: "bordered", header: "light", rhythm: "alternate" },
    plan: {
      hero: ["split", "minimal"],
      heroVideo: false,
      about: ["highlights", "editorial"],
      services: "cards",
      benefits: "steps",
      gallery: "masonry",
      faq: "cards",
      cta: ["card", "card"],
      contact: "cards",
    },
    header: "minimal",
    look: { eyebrow: "bar", cards: "brutal", buttons: "brutal", titles: "tight", background: "grid", scroll: "tilt", progress: "none" },
    motion: { entrance: "zoom", speed: "fast", hover: "lift", hero: "none" },
    buttons: { shape: "square", fill: "solid", text: "uppercase" },
    ticker: "band",
  },
  {
    id: "vidro",
    label: "Vidro",
    description: "Degradês suaves, cards de vidro fosco e menu flutuante em pílula. Moderno e leve.",
    tags: ["Moderno", "Claro", "Tecnológico"],
    seed: {
      colors: {
        background: "#f5f4ff",
        surface: "#ebe8ff",
        text: "#17142e",
        mutedText: "#5b577a",
        primary: "#5b36f2",
        onPrimary: "#ffffff",
        secondary: "#ffd6f2",
        onSecondary: "#17142e",
        accent: "#21c7d9",
        border: "#dcd7f5",
      },
      heading: "sora",
      body: "plus-jakarta-sans",
      radius: "full",
      shadows: "soft",
    },
    scale: "normal",
    layout: { hero: "centered", about: "image-left", features: "cards", cards: "elevated", header: "light", rhythm: "uniform" },
    plan: {
      hero: ["overlap", "centered"],
      heroVideo: false,
      about: ["highlights", "text-only"],
      services: "sticky",
      benefits: "centered",
      gallery: "carousel",
      faq: "accordion",
      cta: ["card", "card"],
      contact: "centered",
    },
    header: "floating",
    look: { eyebrow: "dot", cards: "glass", buttons: "arrow-circle", titles: "gradient", background: "glow", scroll: "reveal", progress: "none" },
    motion: { entrance: "rise", speed: "normal", hover: "lift", hero: "ken-burns" },
    buttons: { shape: "pill", fill: "solid", text: "normal" },
    ticker: "pills",
  },
  {
    id: "atelie",
    label: "Ateliê",
    description: "Serifa elegante, menu dividido com o nome ao centro, links sublinhados e galeria em movimento.",
    tags: ["Serifa", "Sofisticado", "Galeria"],
    seed: {
      colors: {
        background: "#f4efe8",
        surface: "#ebe3d8",
        text: "#221c17",
        mutedText: "#6b6157",
        primary: "#7a4b2e",
        onPrimary: "#ffffff",
        secondary: "#d9cbb8",
        onSecondary: "#221c17",
        accent: "#a88a5c",
        border: "#d6cab9",
      },
      heading: "cormorant-garamond",
      body: "figtree",
      radius: "none",
      shadows: "none",
      spacing: "relaxed",
    },
    scale: "large",
    layout: { hero: "split", about: "image-right", features: "rows", cards: "flat", header: "light", rhythm: "alternate" },
    plan: {
      hero: ["split-reverse", "minimal"],
      heroVideo: false,
      about: ["image-top", "editorial"],
      services: "rows",
      benefits: "numbered",
      gallery: "marquee",
      faq: "stacked",
      cta: ["background", "minimal"],
      contact: "minimal",
    },
    header: "split",
    look: { eyebrow: "none", cards: "outline", buttons: "underline", titles: "normal", background: "plain", scroll: "parallax", progress: "none" },
    motion: { entrance: "fade", speed: "slow", hover: "zoom", hero: "ken-burns" },
    buttons: { shape: "square", fill: "solid", text: "uppercase" },
  },
  {
    id: "suico",
    label: "Suíço",
    description: "Grade rígida, vermelho e preto, rótulos com barra inclinada e cards em carrossel. Preciso e gráfico.",
    tags: ["Minimalista", "Gráfico", "Claro"],
    seed: {
      colors: {
        background: "#ffffff",
        surface: "#f2f2f2",
        text: "#0a0a0a",
        mutedText: "#5c5c5c",
        primary: "#c8000f",
        onPrimary: "#ffffff",
        secondary: "#0a0a0a",
        onSecondary: "#ffffff",
        accent: "#c8000f",
        border: "#d9d9d9",
      },
      heading: "archivo",
      body: "inter",
      radius: "none",
      shadows: "none",
    },
    scale: "large",
    layout: { hero: "split", about: "image-left", features: "cards", cards: "flat", header: "light", rhythm: "contrast" },
    plan: {
      hero: ["panel", "banner"],
      heroVideo: false,
      about: ["editorial", "editorial"],
      services: "carousel",
      benefits: "split",
      gallery: "uniform",
      faq: "split",
      cta: ["centered", "centered"],
      contact: "band",
    },
    header: "classic",
    look: { eyebrow: "slash", cards: "outline", buttons: "plain", titles: "tight", background: "dots", scroll: "reveal", progress: "bar" },
    motion: { entrance: "slide", speed: "fast", hover: "lift", hero: "none" },
    buttons: { shape: "square", fill: "solid", text: "uppercase" },
    ticker: "text",
  },
] as const satisfies readonly StarterTemplate[]

export type StarterTemplateId = (typeof STARTER_TEMPLATES)[number]["id"]
export const STARTER_TEMPLATE_IDS = STARTER_TEMPLATES.map((t) => t.id) as [StarterTemplateId, ...StarterTemplateId[]]
export const DEFAULT_STARTER_TEMPLATE: StarterTemplateId = "essencial"

export function isStarterTemplateId(id: unknown): id is StarterTemplateId {
  return typeof id === "string" && STARTER_TEMPLATES.some((t) => t.id === id)
}

export function starterTemplate(id: StarterTemplateId | undefined): StarterTemplate {
  return STARTER_TEMPLATES.find((t) => t.id === (id ?? DEFAULT_STARTER_TEMPLATE)) ?? STARTER_TEMPLATES[0]
}
