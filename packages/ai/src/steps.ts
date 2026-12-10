import { z } from "zod"
import type { JobGuideline } from "./guidelines"
import {
  ctaTargetSchema,
  FONT_IDS,
  pagePathSchema,
  SECTION_CONTENT_SCHEMAS,
  layoutSchema,
  GENERATED_SECTION_KINDS,
  SECTION_KINDS,
  SECTION_VARIANTS,
  visualReferenceSchema,
  type SectionKind,
} from "@leadstudio/site-schema"

/**
 * Etapas do pipeline (mesma ordem de app.generation_steps() no banco).
 * As saídas das etapas de LLM são objetos PLANOS: a saída estruturada não
 * aceita schemas recursivos, então a árvore do site é montada no código.
 */
export const GENERATION_STEPS = [
  "analyze_lead",
  "segment",
  "positioning",
  "site_plan",
  "page_structure",
  "copywriting",
  "visual_identity",
  "composition",
  "validation",
  "persist",
] as const
export type GenerationStep = (typeof GENERATION_STEPS)[number]

export const LLM_STEPS = [
  "analyze_lead",
  "segment",
  "positioning",
  "site_plan",
  "page_structure",
  "copywriting",
  "visual_identity",
] as const satisfies readonly GenerationStep[]
export type LlmStep = (typeof LLM_STEPS)[number]

export const STEP_LABELS: Record<GenerationStep, string> = {
  analyze_lead: "Análise do lead",
  segment: "Segmento e público",
  positioning: "Posicionamento",
  site_plan: "Plano do site",
  page_structure: "Estrutura das páginas",
  copywriting: "Textos",
  visual_identity: "Identidade visual",
  composition: "Montagem",
  validation: "Validação",
  persist: "Salvando protótipo",
}

const s = (max: number) => z.string().min(1).max(max)

// ---------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------

/** Pedido do usuário (generation_jobs.input). */
/** Id de modelo do OpenRouter: "fornecedor/modelo", com sufixos como ":free". */
export const OPENROUTER_MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,80}$/i

export const generationInputSchema = z
  .object({
    instructions: z.string().trim().max(1000).optional(),
    language: z.enum(["pt-BR", "en-US", "es-ES"]).optional(),
    /** Modelo do OpenRouter escolhido para este job (ex.: "google/gemini-2.5-flash"). Ignorado com a Anthropic. */
    model: z.string().regex(OPENROUTER_MODEL_ID).optional(),
    /** Estilo de um site de referência (só tokens do catálogo), aplicado ao documento final. */
    reference: visualReferenceSchema.optional(),
  })
  .strict()
export type GenerationInput = z.infer<typeof generationInputSchema>

/** Dados reais do lead (worker_generation_context). */
export const leadContextSchema = z.object({
  name: z.string().min(1),
  category: z.string().nullish(),
  niche: z.string().nullish(),
  website_url: z.string().nullish(),
  phone_display: z.string().nullish(),
  email: z.string().nullish(),
  address: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  rating: z.number().nullish(),
  ratings_count: z.number().int().nullish(),
})
export type LeadContext = z.infer<typeof leadContextSchema>

// ---------------------------------------------------------------------------
// Saídas das etapas de LLM
// ---------------------------------------------------------------------------

export const analyzeLeadOutput = z
  .object({
    summary: s(600),
    businessType: s(120),
    knownFacts: z.array(s(200)).max(10),
    probableOfferings: z.array(s(120)).min(1).max(8),
    targetAudience: s(300),
    localContext: s(300),
    dataGaps: z.array(s(200)).max(6),
  })
  .strict()

export const SEGMENTS = [
  "food",
  "beauty",
  "health",
  "fitness",
  "automotive",
  "home_services",
  "professional_services",
  "education",
  "retail",
  "pets",
  "hospitality",
  "events",
  "other",
] as const

export const segmentOutput = z
  .object({
    segment: z.enum(SEGMENTS),
    subsegment: s(120),
    personas: z.array(z.object({ name: s(60), needs: s(300), objections: s(300) }).strict()).min(1).max(3),
    decisionFactors: z.array(s(160)).min(2).max(6),
  })
  .strict()

export const TONES = ["warm", "professional", "sophisticated", "casual", "technical", "energetic"] as const

export const positioningOutput = z
  .object({
    valueProposition: s(200),
    tagline: s(90),
    tone: z.enum(TONES),
    messagingPillars: z.array(s(160)).min(2).max(4),
    commitments: z.array(s(160)).min(2).max(5),
    wordsToAvoid: z.array(s(40)).max(10),
    primaryCta: ctaTargetSchema,
  })
  .strict()

export const sitePlanOutput = z
  .object({
    language: z.enum(["pt-BR", "en-US", "es-ES"]),
    pages: z.array(z.object({ path: pagePathSchema, title: s(60), purpose: s(200) }).strict()).min(1).max(5),
    navigation: z.array(z.object({ path: pagePathSchema, label: s(30) }).strict()).max(7),
  })
  .strict()

/** A IA não monta catálogo (preços e produtos precisam vir do negócio). */
const generatedSectionKindSchema = z.enum(GENERATED_SECTION_KINDS as [Exclude<SectionKind, "catalog">, ...Exclude<SectionKind, "catalog">[]])

export const pageStructureOutput = z
  .object({
    pages: z.array(z.object({ path: pagePathSchema, sections: z.array(generatedSectionKindSchema).min(1).max(8) }).strict()).min(1).max(5),
  })
  .strict()

const sectionCopySchema = z.discriminatedUnion(
  "kind",
  GENERATED_SECTION_KINDS.map((kind) => z.object({ kind: z.literal(kind), content: SECTION_CONTENT_SCHEMAS[kind] }).strict()) as unknown as [
    z.ZodObject<{ kind: z.ZodLiteral<SectionKind>; content: z.ZodType }>,
    ...z.ZodObject<{ kind: z.ZodLiteral<SectionKind>; content: z.ZodType }>[],
  ],
)

export const copywritingOutput = z
  .object({
    pages: z
      .array(
        z
          .object({
            path: pagePathSchema,
            seo: z.object({ title: s(70), description: s(200) }).strict(),
            sections: z.array(sectionCopySchema).min(1).max(8),
          })
          .strict(),
      )
      .min(1)
      .max(5),
    headerCta: z.object({ label: s(40), target: ctaTargetSchema }).strict(),
    footerTagline: s(200),
  })
  .strict()

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)

const variantEnum = <K extends SectionKind>(kind: K) => z.enum(SECTION_VARIANTS[kind].map((v) => v.id) as [string, ...string[]])

/** Modelo visual de cada tipo de seção (os mesmos do editor e dos modelos prontos). */
export const sectionVariantsSchema = z
  .object(Object.fromEntries(SECTION_KINDS.map((k) => [k, variantEnum(k).optional()])) as Record<SectionKind, z.ZodOptional<z.ZodEnum<Record<string, string>>>>)
  .strict()
export type SectionVariantsChoice = Partial<Record<SectionKind, string>>

export const visualIdentityOutput = z
  .object({
    colors: z
      .object({
        background: hex,
        surface: hex,
        text: hex,
        mutedText: hex,
        primary: hex,
        onPrimary: hex,
        secondary: hex,
        onSecondary: hex,
        accent: hex,
        border: hex,
      })
      .strict(),
    typography: z.object({ heading: z.enum(FONT_IDS), body: z.enum(FONT_IDS), scale: z.enum(["compact", "normal", "large"]) }).strict(),
    radius: z.enum(["none", "sm", "md", "lg", "full"]),
    spacing: z.enum(["compact", "normal", "relaxed"]),
    shadows: z.enum(["none", "soft", "strong"]),
    /** Opcional para aceitar saídas da v1–v3; a v4 exige (check). */
    layout: layoutSchema.optional(),
    /** Busca de fotos e vídeo no banco licenciado (inglês). Opcional para saídas da v1–v4; a v5 exige. */
    imagery: z
      .object({
        keywords: z.array(s(40)).min(2).max(6),
        videoQuery: s(60),
      })
      .strict()
      .optional(),
    /** Modelo de cada seção. Opcional para saídas da v1–v5; a v6 exige. */
    sections: sectionVariantsSchema.optional(),
    rationale: s(300),
  })
  .strict()

export const STEP_OUTPUT_SCHEMAS = {
  analyze_lead: analyzeLeadOutput,
  segment: segmentOutput,
  positioning: positioningOutput,
  site_plan: sitePlanOutput,
  page_structure: pageStructureOutput,
  copywriting: copywritingOutput,
  visual_identity: visualIdentityOutput,
} as const satisfies Record<LlmStep, z.ZodType>

export type StepOutput<S extends LlmStep> = z.infer<(typeof STEP_OUTPUT_SCHEMAS)[S]>

/** Tudo que as etapas já produziram, disponível para as seguintes. */
export interface PipelineState {
  lead: LeadContext
  organizationName: string
  input: GenerationInput
  /** Diretrizes da agência copiadas no job (todas as ativas; o filtro por segmento é feito no prompt). */
  guidelines?: JobGuideline[]
  analyze_lead?: StepOutput<"analyze_lead">
  segment?: StepOutput<"segment">
  positioning?: StepOutput<"positioning">
  site_plan?: StepOutput<"site_plan">
  page_structure?: StepOutput<"page_structure">
  copywriting?: StepOutput<"copywriting">
  visual_identity?: StepOutput<"visual_identity">
}
