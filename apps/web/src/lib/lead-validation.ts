import { normalizeWebsiteUrl, toE164 } from "@leadstudio/core/contact"
import { z } from "zod"

/** Schemas de leads, pipeline e prospecção — compartilhados entre cliente e servidor. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null)

/** Converte telefone brasileiro ou internacional para E.164. */
export function phoneToE164(raw: string): string | null {
  const value = raw.trim()
  if (value === "") return null
  if (value.startsWith("+")) return toE164(value)
  const digits = value.replace(/\D/g, "").replace(/^0+/, "")
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return `+${digits}`
  return null
}

export const leadFormSchema = z
  .object({
    name: z.string().trim().min(1, "Informe o nome da empresa.").max(200, "Use no máximo 200 caracteres."),
    niche: optionalText(80),
    category: optionalText(120),
    websiteUrl: z
      .string()
      .trim()
      .max(2048)
      .optional()
      .transform((v, ctx) => {
        if (!v) return null
        const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`
        const normalized = normalizeWebsiteUrl(withScheme)
        if (!normalized) {
          ctx.addIssue({ code: "custom", message: "Informe uma URL válida (http/https)." })
          return z.NEVER
        }
        return normalized
      }),
    phone: z
      .string()
      .trim()
      .max(40)
      .optional()
      .transform((v, ctx) => {
        if (!v) return { e164: null, display: null }
        const e164 = phoneToE164(v)
        if (!e164) {
          ctx.addIssue({ code: "custom", message: "Telefone inválido. Ex.: (11) 99999-0001 ou +55 11 99999-0001." })
          return z.NEVER
        }
        return { e164, display: v }
      }),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .optional()
      .transform((v, ctx) => {
        if (!v) return null
        if (!z.email().safeParse(v).success) {
          ctx.addIssue({ code: "custom", message: "Informe um e-mail válido." })
          return z.NEVER
        }
        return v
      }),
    address: optionalText(400),
    city: optionalText(120),
    state: optionalText(80),
    doNotContact: z.boolean().default(false),
  })
  .strict()

export type LeadFormInput = z.input<typeof leadFormSchema>
export type LeadFormValues = z.output<typeof leadFormSchema>

export const noteSchema = z.string().trim().min(1, "Escreva a nota.").max(5000, "Use no máximo 5000 caracteres.")

export const tagNameSchema = z.string().trim().min(1, "Informe a tag.").max(32, "Use no máximo 32 caracteres.")

export const TAG_COLORS = ["neutral", "primary", "success", "warning", "danger", "violet"] as const
export const tagColorSchema = z.enum(TAG_COLORS)

export const reminderSchema = z.object({
  remindAt: z.iso.datetime({ offset: true, error: "Informe data e hora." }),
  note: z.string().trim().min(1, "Descreva o lembrete.").max(500, "Use no máximo 500 caracteres."),
})

export const stageNameSchema = z.string().trim().min(1, "Informe o nome.").max(40, "Use no máximo 40 caracteres.")

// --- Listagem de leads (parâmetros de URL) ------------------------------------------
export const LEADS_PAGE_SIZE = 25

export const leadListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  stage: z.uuid().optional().catch(undefined),
  owner: z.union([z.literal("me"), z.literal("none"), z.uuid()]).optional().catch(undefined),
  website: z.enum(["with", "without"]).optional().catch(undefined),
  minScore: z.coerce.number().int().min(0).max(100).optional().catch(undefined),
  sort: z.enum(["recent", "score", "name"]).default("recent").catch("recent"),
  /** Visualização: pastas (nicho → região → leads) ou lista completa. */
  view: z.enum(["folders", "list"]).optional().catch(undefined),
  /** Pasta de nicho e de cidade abertas ("__none" = sem nicho/cidade). */
  niche: z.string().trim().min(1).max(120).optional().catch(undefined),
  city: z.string().trim().min(1).max(120).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
})

export type LeadListParams = z.output<typeof leadListParamsSchema>

// --- Prospecção ----------------------------------------------------------------------
const ufSchema = z.string().regex(/^[A-Z]{2}$/, "UF inválida.")

export const placeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("city"), ibge: z.number().int().min(1_000_000).max(9_999_999), name: z.string().trim().min(1).max(80), uf: ufSchema }),
  z.object({ kind: z.literal("state"), uf: ufSchema, name: z.string().trim().min(1).max(40) }),
])

export type PlaceInput = z.infer<typeof placeSchema>

export const prospectingSearchSchema = z.object({
  keyword: z.string().trim().min(2, "Informe o nicho ou palavra-chave.").max(80, "Use no máximo 80 caracteres."),
  region: z.string().trim().max(120, "Use no máximo 120 caracteres.").default(""),
  center: z
    .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
    .nullable()
    .default(null),
  radiusKm: z.number().min(0.5).max(50).default(5),
  /** Quantidade de leads a prospectar (limita também o que é pedido ao OpenStreetMap). */
  limit: z.number().int().min(1, "Mínimo de 1 lead.").max(100, "Máximo de 100 leads por busca.").default(20),
  /** Cidade ou estado escolhido no autocomplete (dados do IBGE). */
  place: placeSchema.nullable().default(null),
})

export type ProspectingSearchInput = z.input<typeof prospectingSearchSchema>

/** Item de importação: dados vêm da busca; o servidor revalida e recalcula o score. */
export const importItemSchema = z.object({
  /** Identificador do OpenStreetMap: "node/123", "way/456" ou "relation/789". */
  placeId: z.string().regex(/^(node|way|relation)\/[1-9][0-9]{0,15}$/),
  name: z.string().trim().min(1).max(200),
  address: z.string().max(400).nullable(),
  city: z.string().max(120).nullable(),
  state: z.string().max(80).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  websiteUrl: z.string().max(2048).nullable(),
  phoneE164: z.string().regex(/^\+[1-9][0-9]{7,14}$/).nullable(),
  phoneDisplay: z.string().max(40).nullable(),
  email: z.string().max(254).nullable(),
  category: z.string().max(120).nullable(),
  primaryType: z.string().max(80).nullable(),
  openingHours: z.string().max(255).nullable(),
})

export const importSchema = z.object({
  orgId: z.uuid(),
  searchId: z.uuid().nullable(),
  niche: z.string().trim().max(80).nullable(),
  items: z.array(importItemSchema).min(1, "Selecione ao menos um resultado.").max(60, "Importe no máximo 60 por vez."),
})

/** Mesma normalização de `app.normalize_text` (SQL) para busca por nome. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}
