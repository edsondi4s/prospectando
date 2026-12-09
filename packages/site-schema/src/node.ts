import { z } from "zod"
import { iconSchema } from "./icons"
import { assetImageSchema, backdropSchema, stockImageSchema } from "./media"
import { sectionSourceSchema } from "./section-content"
import {
  colorRoleSchema,
  fontSizeSchema,
  fontWeightSchema,
  maxWidthSchema,
  radiusSchema,
  shadowSchema,
  spaceSchema,
} from "./tokens"

/**
 * Nós do SiteDocument (ADR-005): catálogo FECHADO de componentes, props
 * validadas por tipo e estilos por tokens. Nada aqui é HTML ou CSS livre —
 * o renderer escapa todo texto e converte tokens em CSS.
 */

// ---------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------
export const nodeIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{4,40}$/, "Identificador de nó inválido.")

const SAFE_ABSOLUTE = /^(https?:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+|tel:\+?[0-9()\-\s]{6,20})$/i
const SAFE_RELATIVE = /^(\/[a-z0-9\-/]*|#[a-z0-9-]{1,60})$/

/** Links: http(s), mailto, tel, caminho interno ou âncora. Nunca javascript:/data:. */
export const hrefSchema = z
  .string()
  .max(2048)
  .refine((v) => SAFE_ABSOLUTE.test(v) || SAFE_RELATIVE.test(v), "Link inválido (use http/https, mailto, tel, /caminho ou #âncora).")

/** Remove caracteres de controle (exceto tab/quebras de linha) e espaços nas pontas. */
function stripControl(v: string): string {
  let out = ""
  for (const ch of v) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 32 || code === 9 || code === 10 || code === 13) out += ch
  }
  return out.trim()
}

const plain = (max: number) => z.string().max(max).transform(stripControl)

/** Texto rico: sequência de trechos com marcas permitidas (R-09: sem HTML). */
export const richTextSchema = z
  .array(
    z.object({
      text: plain(2000),
      bold: z.boolean().optional(),
      italic: z.boolean().optional(),
      href: hrefSchema.optional(),
    }),
  )
  .min(1)
  .max(50)
export type RichText = z.infer<typeof richTextSchema>

/**
 * Imagens: placeholder descritivo, asset enviado ou foto de banco licenciado
 * (Pexels, com crédito). R-02: nunca fotos do Google ou de sites de terceiros.
 */
export const imageSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("placeholder"), description: plain(200) }),
  assetImageSchema,
  stockImageSchema,
])
export type ImageSource = z.infer<typeof imageSourceSchema>

export { ICONS, iconSchema, type IconName } from "./icons"

/** Disposições do cabeçalho e do rodapé (editáveis no painel Site). */
export const HEADER_VARIANTS = ["classic", "centered", "compact", "floating", "split", "minimal", "pills"] as const
export type HeaderVariant = (typeof HEADER_VARIANTS)[number]
export const FOOTER_VARIANTS = ["columns", "centered", "compact"] as const
export type FooterVariant = (typeof FOOTER_VARIANTS)[number]

// ---------------------------------------------------------------------------
// Estilo (por breakpoint) e animação
// ---------------------------------------------------------------------------
export const styleSchema = z
  .object({
    paddingX: spaceSchema,
    paddingY: spaceSchema,
    marginTop: spaceSchema,
    marginBottom: spaceSchema,
    gap: spaceSchema,
    background: z.union([colorRoleSchema, z.literal("transparent")]),
    color: colorRoleSchema,
    textAlign: z.enum(["left", "center", "right"]),
    align: z.enum(["start", "center", "end", "stretch"]),
    justify: z.enum(["start", "center", "end", "between"]),
    direction: z.enum(["row", "column"]),
    wrap: z.boolean(),
    columns: z.number().int().min(1).max(6),
    maxWidth: maxWidthSchema,
    fontSize: fontSizeSchema,
    fontWeight: fontWeightSchema,
    radius: radiusSchema,
    shadow: shadowSchema,
    border: z.boolean(),
    hidden: z.boolean(),
  })
  .partial()
  .strict()
export type Style = z.infer<typeof styleSchema>

export const responsiveStyleSchema = z
  .object({ base: styleSchema, md: styleSchema.optional(), lg: styleSchema.optional() })
  .strict()
export type ResponsiveStyle = z.infer<typeof responsiveStyleSchema>

export const animationSchema = z
  .object({
    kind: z.enum(["fade", "slide-up", "slide-left", "scale"]),
    delayMs: z.number().int().min(0).max(2000).default(0),
  })
  .strict()

// ---------------------------------------------------------------------------
// Catálogo de componentes
// ---------------------------------------------------------------------------
const linkSchema = z.object({ label: plain(60).pipe(z.string().min(1)), href: hrefSchema }).strict()

export const PROPS_SCHEMAS = {
  page: z.object({}).strict(),
  section: z
    .object({
      anchor: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
      label: plain(80).optional(),
      /** Foto/vídeo de fundo com camada escura (hero imersivo, chamadas). */
      backdrop: backdropSchema.optional(),
      /**
       * Conteúdo e modelo de origem da seção (editor): a árvore é remontada a
       * partir daqui ao editar o texto ou trocar o modelo. Ausente em seções
       * antigas, que continuam editáveis elemento a elemento.
       */
      source: sectionSourceSchema.optional(),
    })
    .strict(),
  container: z.object({}).strict(),
  /** sticky: o bloco fica parado ao rolar (telas largas), ex.: título ao lado de uma lista. */
  stack: z.object({ sticky: z.boolean().optional() }).strict(),
  /**
   * layout: grid (padrão); carousel = itens lado a lado com rolagem e setas;
   * stack = itens que se empilham ao rolar (cada um fica preso sobre o anterior).
   */
  grid: z.object({ layout: z.enum(["grid", "carousel", "stack"]).optional() }).strict(),
  heading: z.object({ level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), text: plain(200).pipe(z.string().min(1)) }).strict(),
  text: z
    .object({
      content: richTextSchema,
      /**
       * Papel tipográfico (opcional): eyebrow = rótulo curto acima do título;
       * lead = parágrafo de abertura maior; stat = número/dado em destaque;
       * label = legenda pequena de um dado.
       */
      variant: z.enum(["eyebrow", "lead", "stat", "label"]).optional(),
    })
    .strict(),
  image: z
    .object({
      source: imageSourceSchema,
      alt: plain(200),
      aspectRatio: z.enum(["1:1", "4:3", "3:2", "16:9", "3:4"]),
      priority: z.boolean().optional(),
    })
    .strict(),
  button: z.object({ label: plain(60).pipe(z.string().min(1)), href: hrefSchema, variant: z.enum(["primary", "secondary", "outline"]) }).strict(),
  icon: z.object({ name: iconSchema, label: plain(60).optional() }).strict(),
  list: z.object({ items: z.array(plain(300).pipe(z.string().min(1))).min(1).max(20), ordered: z.boolean(), icon: iconSchema.optional() }).strict(),
  header: z
    .object({
      brand: plain(80).pipe(z.string().min(1)),
      links: z.array(linkSchema).max(7),
      cta: linkSchema.optional(),
      /** Logotipo enviado pelo usuário (o nome continua no `alt` e no SEO). */
      logo: assetImageSchema.optional(),
      logoSize: z.enum(["sm", "md", "lg"]).optional(),
      /** Com logotipo: mostrar também o nome ao lado (padrão: sim). */
      showBrand: z.boolean().optional(),
      /** Disposição: clássico (padrão), centralizado ou compacto (menu sempre recolhido). */
      variant: z.enum(HEADER_VARIANTS).optional(),
    })
    .strict(),
  footer: z
    .object({
      brand: plain(80).pipe(z.string().min(1)),
      tagline: plain(200).optional(),
      links: z.array(linkSchema).max(10),
      contact: z.array(z.object({ icon: iconSchema, label: plain(120).pipe(z.string().min(1)), href: hrefSchema.optional() }).strict()).max(6),
      legal: plain(200),
      logo: assetImageSchema.optional(),
      /** Disposição: colunas (padrão), centralizado ou compacto (uma linha). */
      variant: z.enum(FOOTER_VARIANTS).optional(),
    })
    .strict(),
  form: z
    .object({
      kind: z.literal("contact"),
      title: plain(120).optional(),
      fields: z.array(z.enum(["name", "email", "phone", "message", "company"])).min(1).max(5),
      submitLabel: plain(40).pipe(z.string().min(1)),
      successMessage: plain(200).pipe(z.string().min(1)),
    })
    .strict(),
  gallery: z
    .object({
      images: z
        .array(z.object({ source: imageSourceSchema, alt: plain(200) }).strict())
        .min(1)
        .max(12),
      /**
       * mosaic = primeira foto em destaque; masonry = alturas variadas; strip = faixa com rolagem lateral;
       * carousel = uma foto por vez com setas; marquee = fotos passando sozinhas.
       */
      layout: z.enum(["mosaic", "masonry", "strip", "carousel", "marquee"]).optional(),
    })
    .strict(),
  /** Perguntas que abrem e fecham (sanfona); funciona sem JavaScript (<details>). */
  accordion: z
    .object({
      items: z
        .array(z.object({ question: plain(160).pipe(z.string().min(1)), answer: plain(600).pipe(z.string().min(1)) }).strict())
        .min(1)
        .max(12),
    })
    .strict(),
  divider: z.object({}).strict(),
  /** Faixa de palavras em movimento contínuo (ticker). Para ao passar o mouse e sem movimento reduzido. */
  marquee: z
    .object({
      items: z.array(plain(80).pipe(z.string().min(1))).min(1).max(16),
      /** text = palavras grandes; outline = só o contorno das letras; pill = etiquetas. */
      look: z.enum(["text", "outline", "pill", "hatch"]).optional(),
      speed: z.enum(["slow", "normal", "fast"]).optional(),
      separator: z.enum(["dot", "star", "slash", "none"]).optional(),
      reverse: z.boolean().optional(),
    })
    .strict(),
} as const

export type ComponentType = keyof typeof PROPS_SCHEMAS
export const COMPONENT_TYPES = Object.keys(PROPS_SCHEMAS) as ComponentType[]
export const componentTypeSchema = z.enum(COMPONENT_TYPES as [ComponentType, ...ComponentType[]])
export type PropsOf<T extends ComponentType> = z.infer<(typeof PROPS_SCHEMAS)[T]>

/** Tipos que aceitam filhos e quais filhos aceitam. */
export const CONTAINER_TYPES: ReadonlySet<ComponentType> = new Set(["page", "section", "container", "stack", "grid"])
const ROOT_ONLY: ReadonlySet<ComponentType> = new Set(["page", "header", "footer"])

export interface NodeMeta {
  name?: string | undefined
  locked?: boolean | undefined
  hidden?: boolean | undefined
}

export type SiteNode = {
  [T in ComponentType]: {
    id: string
    type: T
    props: PropsOf<T>
    style?: ResponsiveStyle | undefined
    animation?: z.infer<typeof animationSchema> | undefined
    children?: SiteNode[] | undefined
    meta?: NodeMeta | undefined
  }
}[ComponentType]

const metaSchema = z
  .object({ name: plain(60).optional(), locked: z.boolean().optional(), hidden: z.boolean().optional() })
  .strict()

/** Esquema estrutural (recursivo). As props são validadas por tipo em `validateNodeTree`. */
const rawNodeSchema: z.ZodType<{
  id: string
  type: ComponentType
  props: unknown
  style?: ResponsiveStyle | undefined
  animation?: z.infer<typeof animationSchema> | undefined
  children?: unknown[] | undefined
  meta?: NodeMeta | undefined
}> = z.lazy(() =>
  z
    .object({
      id: nodeIdSchema,
      type: componentTypeSchema,
      props: z.unknown(),
      style: responsiveStyleSchema.optional(),
      animation: animationSchema.optional(),
      children: z.array(rawNodeSchema).max(200).optional(),
      meta: metaSchema.optional(),
    })
    .strict(),
)

export const LIMITS = { maxDepth: 12, maxNodesPerTree: 800 } as const

/**
 * Valida uma árvore de nós: estrutura, props por tipo, filhos permitidos,
 * profundidade, quantidade e unicidade de ids (via `seenIds`, compartilhado
 * entre as árvores de um documento).
 */
export const nodeTreeSchema = (expectedRoot: ComponentType, seenIds = new Set<string>()) =>
  rawNodeSchema.transform((root, ctx) => {
    let count = 0
    const visit = (node: z.infer<typeof rawNodeSchema>, depth: number, path: (string | number)[]): SiteNode | null => {
      count++
      if (count > LIMITS.maxNodesPerTree) {
        ctx.addIssue({ code: "custom", message: `Mais de ${LIMITS.maxNodesPerTree} elementos.`, path })
        return null
      }
      if (depth > LIMITS.maxDepth) {
        ctx.addIssue({ code: "custom", message: `Aninhamento acima de ${LIMITS.maxDepth} níveis.`, path })
        return null
      }
      if (seenIds.has(node.id)) {
        ctx.addIssue({ code: "custom", message: `Identificador duplicado: ${node.id}.`, path: [...path, "id"] })
      }
      seenIds.add(node.id)
      if (depth === 0 && node.type !== expectedRoot) {
        ctx.addIssue({ code: "custom", message: `A raiz deve ser "${expectedRoot}".`, path: [...path, "type"] })
      }
      if (depth > 0 && ROOT_ONLY.has(node.type)) {
        ctx.addIssue({ code: "custom", message: `"${node.type}" só pode ser raiz.`, path: [...path, "type"] })
      }
      const props = PROPS_SCHEMAS[node.type].safeParse(node.props ?? {})
      if (!props.success) {
        for (const issue of props.error.issues) {
          ctx.addIssue({ code: "custom", message: issue.message, path: [...path, "props", ...issue.path.map((p) => String(p))] })
        }
      }
      if (node.children && node.children.length > 0 && !CONTAINER_TYPES.has(node.type)) {
        ctx.addIssue({ code: "custom", message: `"${node.type}" não aceita elementos internos.`, path: [...path, "children"] })
      }
      const children = (node.children ?? [])
        .map((c, i) => visit(c as z.infer<typeof rawNodeSchema>, depth + 1, [...path, "children", i]))
        .filter((c): c is SiteNode => c !== null)
      return {
        id: node.id,
        type: node.type,
        props: (props.success ? props.data : {}) as never,
        ...(node.style ? { style: node.style } : {}),
        ...(node.animation ? { animation: node.animation } : {}),
        ...(CONTAINER_TYPES.has(node.type) ? { children } : {}),
        ...(node.meta ? { meta: node.meta } : {}),
      } as SiteNode
    }
    return visit(root, 0, []) ?? z.NEVER
  })

/** Percorre a árvore em profundidade. */
export function walk(node: SiteNode, fn: (n: SiteNode, depth: number) => void, depth = 0): void {
  fn(node, depth)
  for (const child of node.children ?? []) walk(child, fn, depth + 1)
}
