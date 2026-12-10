import { z } from "zod"
import { iconSchema } from "./icons"
import { mediaLibrarySchema } from "./media"

/**
 * Conteúdo PLANO de cada tipo de seção (adequado a saída estruturada de LLM e
 * a formulários do editor) e o catálogo de modelos visuais por tipo. A árvore
 * de nós é montada em `sections.ts` a partir daqui.
 */

const text = (max: number) => z.string().min(1).max(max)

export const ctaTargetSchema = z.enum(["contact", "whatsapp", "phone", "services"])
export type CtaTarget = z.infer<typeof ctaTargetSchema>

export const ctaSchema = z.object({ label: text(40), target: ctaTargetSchema }).strict()
export const featureItemSchema = z.object({ title: text(80), description: text(300), icon: iconSchema }).strict()
export type FeatureItem = z.infer<typeof featureItemSchema>

export const catalogItemSchema = z
  .object({
    name: text(80),
    /** Categoria opcional (ex.: "Banho e tosa"), usada para agrupar. */
    category: z.string().max(40),
    /** Resumo curto mostrado no card. */
    summary: text(200),
    /** Texto completo da página do item; parágrafos separados por linha em branco. */
    description: z.string().max(2000),
    /** Preço como o negócio quer mostrar (ex.: "R$ 80,00", "A partir de R$ 50"). Vazio = "Sob consulta". */
    price: z.string().max(40),
    imageDescription: text(200),
  })
  .strict()
export type CatalogItem = z.infer<typeof catalogItemSchema>

export const SECTION_CONTENT_SCHEMAS = {
  hero: z
    .object({
      eyebrow: z.string().max(60),
      headline: text(90),
      subheadline: text(240),
      primaryCta: ctaSchema,
      imageDescription: text(200),
      /** Etiquetas curtas (serviços) sobre a foto, no modelo "vitrine". Opcional. */
      tags: z.array(text(40)).max(6).optional(),
      /** Descrições das fotos seguintes do carrossel (modelo "carrossel"). Opcional. */
      slides: z.array(text(200)).max(4).optional(),
    })
    .strict(),
  about: z
    .object({
      heading: text(80),
      paragraphs: z.array(text(600)).min(1).max(3),
      highlights: z.array(text(120)).max(4),
      imageDescription: text(200),
    })
    .strict(),
  services: z
    .object({ heading: text(80), intro: z.string().max(300), items: z.array(featureItemSchema).min(2).max(8) })
    .strict(),
  benefits: z
    .object({ heading: text(80), intro: z.string().max(300), items: z.array(featureItemSchema).min(2).max(6) })
    .strict(),
  gallery: z
    .object({ heading: text(80), images: z.array(z.object({ description: text(200) }).strict()).min(3).max(6) })
    .strict(),
  faq: z
    .object({
      heading: text(80),
      items: z.array(z.object({ question: text(160), answer: text(600) }).strict()).min(2).max(6),
    })
    .strict(),
  cta: z.object({ headline: text(90), text: text(300), cta: ctaSchema }).strict(),
  contact: z.object({ heading: text(80), text: text(300), showForm: z.boolean() }).strict(),
  /** Faixa animada com palavras curtas (serviços, bairro, diferenciais). */
  ticker: z.object({ items: z.array(text(40)).min(3).max(12) }).strict(),
  /**
   * Catálogo de produtos ou serviços cadastrados por formulário. Cada
   * item ganha uma página (/catalogo/<nome>) e um botão que abre o WhatsApp
   * com a mensagem preenchida. Preço vazio = "Sob consulta". Nunca gerado
   * pela IA nem pelo modelo pronto (preços não podem ser inventados).
   */
  catalog: z
    .object({
      heading: text(80),
      intro: z.string().max(300),
      /** Texto do botão de pedido (padrão: "Pedir pelo WhatsApp"). */
      orderLabel: z.string().max(40),
      /**
       * Itens: vêm do cadastro (banco) na hora de exibir; o editor não guarda
       * itens aqui. Sem itens, a seção não aparece no site publicado.
       */
      items: z.array(catalogItemSchema).max(100).optional(),
    })
    .strict(),
} as const

export type SectionKind = keyof typeof SECTION_CONTENT_SCHEMAS
export const SECTION_KINDS = Object.keys(SECTION_CONTENT_SCHEMAS) as SectionKind[]
export const sectionKindSchema = z.enum(SECTION_KINDS as [SectionKind, ...SectionKind[]])
/** Seções que a IA e os modelos prontos podem montar (o catálogo depende de dados reais do negócio). */
export const GENERATED_SECTION_KINDS = SECTION_KINDS.filter((k) => k !== "catalog") as Exclude<SectionKind, "catalog">[]
export type SectionContent<K extends SectionKind> = z.infer<(typeof SECTION_CONTENT_SCHEMAS)[K]>

export const SECTION_ANCHORS: Record<SectionKind, string> = {
  hero: "inicio",
  about: "sobre",
  services: "servicos",
  benefits: "diferenciais",
  gallery: "galeria",
  faq: "perguntas",
  cta: "chamada",
  contact: "contato",
  ticker: "destaques",
  catalog: "catalogo",
}

/** Nome de cada tipo de seção na interface. */
export const SECTION_LABELS: Record<SectionKind, string> = {
  hero: "Abertura",
  about: "Sobre",
  services: "Serviços",
  benefits: "Diferenciais",
  gallery: "Galeria",
  faq: "Perguntas frequentes",
  cta: "Chamada para ação",
  contact: "Contato",
  ticker: "Faixa animada",
  catalog: "Catálogo de produtos e serviços",
}

const FEATURE_VARIANTS = [
  { id: "cards", label: "Cards", description: "Cards numerados em grade." },
  { id: "list", label: "Lista", description: "Ícone e texto em duas colunas." },
  { id: "rows", label: "Linhas", description: "Linhas separadas por divisórias." },
  { id: "numbered", label: "Editorial numerado", description: "Números grandes, estilo revista." },
  { id: "centered", label: "Ícones centralizados", description: "Ícone em destaque, texto centralizado." },
  { id: "split", label: "Título ao lado", description: "Título fixo à esquerda, itens empilhados à direita." },
  { id: "steps", label: "Passo a passo", description: "Etapas numeradas em sequência, ligadas por uma linha." },
  { id: "band", label: "Faixa de destaque", description: "Itens sobre faixa na cor da marca." },
  { id: "carousel", label: "Carrossel", description: "Cards lado a lado que deslizam, com setas." },
  { id: "stacked", label: "Cards empilhados", description: "Cards grandes que se sobrepõem ao rolar a página." },
  { id: "sticky", label: "Título fixo", description: "Título parado à esquerda enquanto os cards rolam à direita." },
] as const

/**
 * Modelos visuais por tipo de seção. O primeiro de cada lista é o padrão. Os
 * ids de hero/about/serviços coincidem com as opções de `theme.layout`.
 */
export const SECTION_VARIANTS = {
  hero: [
    { id: "split", label: "Texto e imagem", description: "Texto à esquerda, foto à direita." },
    { id: "split-reverse", label: "Imagem e texto", description: "Foto à esquerda, texto à direita." },
    { id: "centered", label: "Centralizado", description: "Texto centralizado com foto larga abaixo." },
    { id: "immersive", label: "Foto de fundo", description: "Foto ocupando a tela, texto à esquerda por cima." },
    { id: "background-center", label: "Foto de fundo centralizada", description: "Foto ocupando a tela, texto no centro." },
    { id: "video", label: "Vídeo de fundo", description: "Vídeo em loop, texto na parte de baixo da tela (estilo cinema)." },
    { id: "overlap", label: "Card sobre a foto", description: "Foto larga com o texto num card sobreposto." },
    { id: "panel", label: "Painel dividido", description: "Metade na cor da marca com o texto, metade foto." },
    { id: "banner", label: "Faixa de cor", description: "Faixa na cor da marca, sem foto." },
    { id: "minimal", label: "Tipográfico", description: "Só texto, com título grande." },
    { id: "slider", label: "Carrossel de fotos", description: "Fotos de fundo que trocam sozinhas, com setas e indicadores; texto no centro." },
    { id: "showcase", label: "Vitrine", description: "Foto num card arredondado, etiquetas de serviços, nota do Google e barra inferior." },
  ],
  about: [
    { id: "image-left", label: "Imagem à esquerda", description: "Foto ao lado do texto." },
    { id: "image-right", label: "Imagem à direita", description: "Texto primeiro, foto ao lado." },
    { id: "image-top", label: "Foto larga no topo", description: "Foto panorâmica e texto em duas colunas abaixo." },
    { id: "background", label: "Foto de fundo", description: "Texto em destaque sobre a foto." },
    { id: "overlap", label: "Card sobre a foto", description: "Texto num card que avança sobre a foto." },
    { id: "editorial", label: "Editorial", description: "Título grande à esquerda, texto à direita, sem foto." },
    { id: "text-only", label: "Só texto", description: "Coluna de leitura, sem foto." },
    { id: "highlights", label: "Destaques em cards", description: "Texto e destaques em cards ao lado." },
    { id: "statement", label: "Frase em destaque", description: "Rótulo e foto pequena à esquerda, título e texto grandes em dois tons à direita." },
  ],
  services: FEATURE_VARIANTS,
  benefits: FEATURE_VARIANTS,
  gallery: [
    { id: "mosaic", label: "Mosaico", description: "Primeira foto em destaque." },
    { id: "masonry", label: "Alturas variadas", description: "Colunas com fotos de alturas diferentes." },
    { id: "featured", label: "Destaque e lista", description: "Uma foto grande ao lado de fotos menores." },
    { id: "strip", label: "Faixa deslizante", description: "Fotos em fila com rolagem lateral." },
    { id: "split", label: "Texto e fotos", description: "Título à esquerda, fotos em grade à direita." },
    { id: "uniform", label: "Grade uniforme", description: "Fotos do mesmo tamanho em três colunas." },
    { id: "wide", label: "Fotos largas", description: "Fotos panorâmicas em duas colunas." },
    { id: "carousel", label: "Carrossel", description: "Fotos grandes que deslizam, com setas." },
    { id: "marquee", label: "Faixa em movimento", description: "Fotos passando sozinhas, de ponta a ponta." },
  ],
  faq: [
    { id: "split", label: "Duas colunas", description: "Título à esquerda, perguntas à direita." },
    { id: "accordion", label: "Sanfona", description: "Perguntas que abrem ao clicar, em uma coluna." },
    { id: "accordion-split", label: "Sanfona com título ao lado", description: "Título à esquerda, perguntas que abrem à direita." },
    { id: "stacked", label: "Coluna única", description: "Perguntas centralizadas em uma coluna." },
    { id: "cards", label: "Cards", description: "Cada pergunta em um card." },
  ],
  cta: [
    { id: "split", label: "Faixa com botão ao lado", description: "Faixa na cor da marca." },
    { id: "centered", label: "Centralizado", description: "Faixa com texto e botão no centro." },
    { id: "background", label: "Foto de fundo", description: "Foto escurecida com o convite por cima." },
    { id: "card", label: "Card destacado", description: "Bloco arredondado sobre o fundo do site." },
    { id: "contact", label: "Com WhatsApp e telefone", description: "Convite com botões diretos de WhatsApp e ligação." },
    { id: "minimal", label: "Discreto", description: "Sem faixa de cor: título e botão sobre o fundo do site." },
  ],
  contact: [
    { id: "split", label: "Texto e contatos", description: "Texto ao lado do card de contatos ou formulário." },
    { id: "cards", label: "Card por canal", description: "Um card para cada forma de contato." },
    { id: "band", label: "Faixa de cor", description: "Faixa na cor da marca com botões e contatos." },
    { id: "centered", label: "Centralizado", description: "Texto centralizado e contatos abaixo." },
    { id: "minimal", label: "Compacto", description: "Contatos em linha, sem card." },
  ],
  ticker: [
    { id: "text", label: "Palavras grandes", description: "Palavras em movimento separadas por pontos." },
    { id: "outline", label: "Contorno", description: "Letras vazadas, só o contorno, em movimento." },
    { id: "pills", label: "Etiquetas", description: "Etiquetas arredondadas passando devagar." },
    { id: "band", label: "Faixa de cor", description: "Faixa na cor da marca com as palavras em movimento." },
    { id: "hatch", label: "Etapas com hachuras", description: "Palavras paradas, separadas por faixas de linhas finas." },
  ],
  catalog: [
    { id: "grid", label: "Cards com foto", description: "Foto, nome, resumo e preço em cards; botão de WhatsApp em cada um." },
    { id: "list", label: "Lista com preços", description: "Linhas com foto pequena, nome, resumo e preço à direita (estilo cardápio)." },
    { id: "carousel", label: "Carrossel", description: "Cards com foto lado a lado que deslizam, com setas." },
  ],
} as const satisfies Record<SectionKind, readonly { id: string; label: string; description: string }[]>

export type SectionVariant<K extends SectionKind = SectionKind> = (typeof SECTION_VARIANTS)[K][number]["id"]

export function isSectionVariant(kind: SectionKind, variant: string): boolean {
  return SECTION_VARIANTS[kind].some((v) => v.id === variant)
}

/** Ajustes da seção que sobrevivem à remontagem (fundo, respiro, visibilidade por tela). */
export const sectionOptionsSchema = z
  .object({
    background: z.enum(["background", "surface", "primary"]).optional(),
    spacing: z.enum(["compact", "normal", "relaxed"]).optional(),
    hideOnMobile: z.boolean().optional(),
    hideOnDesktop: z.boolean().optional(),
  })
  .strict()
export type SectionOptions = z.infer<typeof sectionOptionsSchema>

/** Origem da seção: tipo, modelo, conteúdo plano, fotos usadas e ajustes. */
export const sectionSourceSchema = z
  .object({
    kind: sectionKindSchema,
    variant: z.string().regex(/^[a-z-]{2,30}$/),
    content: z.unknown(),
    media: mediaLibrarySchema.optional(),
    /** Avaliação real do Google (dados do lead), exibida na abertura. */
    rating: z.object({ value: z.number().min(0).max(5), count: z.number().int().min(0).max(10_000_000) }).strict().optional(),
    options: sectionOptionsSchema.optional(),
  })
  .strict()
  .superRefine((src, ctx) => {
    if (!isSectionVariant(src.kind, src.variant)) {
      ctx.addIssue({ code: "custom", message: `Modelo "${src.variant}" não existe para ${src.kind}.`, path: ["variant"] })
    }
    const content = SECTION_CONTENT_SCHEMAS[src.kind].safeParse(src.content)
    if (!content.success) {
      for (const issue of content.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: ["content", ...issue.path.map((p) => String(p))] })
      }
    }
  })
export type SectionSource = z.infer<typeof sectionSourceSchema>
