import { z } from "zod"
import { nodeTreeSchema, type SiteNode } from "./node"
import { themeSchema, type Theme } from "./tokens"

export const SCHEMA_VERSION = 1 as const

const plain = (max: number) => z.string().max(max).transform((v) => v.trim())

export const pagePathSchema = z
  .string()
  .regex(/^\/([a-z0-9-]+(\/[a-z0-9-]+)*)?$/, "Caminho inválido (ex.: /, /servicos, /contato).")
  .max(120)

export const pageSeoSchema = z
  .object({
    title: plain(70),
    description: plain(200),
    noindex: z.boolean().optional(),
  })
  .strict()
export type PageSeo = z.infer<typeof pageSeoSchema>

/** Dados do negócio usados em SEO local (JSON-LD) e no rodapé. */
export const businessSchema = z
  .object({
    name: plain(120).pipe(z.string().min(1)),
    category: plain(120).optional(),
    phone: plain(40).optional(),
    email: z.email().max(254).optional(),
    address: plain(400).optional(),
    city: plain(120).optional(),
    state: plain(80).optional(),
  })
  .strict()

const rawDocumentSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    language: z.enum(["pt-BR", "en-US", "es-ES"]),
    business: businessSchema,
    theme: themeSchema,
    globals: z.object({ header: z.unknown(), footer: z.unknown() }).strict(),
    pages: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-zA-Z0-9_-]{4,40}$/),
            path: pagePathSchema,
            title: plain(120).pipe(z.string().min(1)),
            seo: pageSeoSchema,
            root: z.unknown(),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict()

export interface SitePage {
  id: string
  path: string
  title: string
  seo: PageSeo
  root: SiteNode
}

export interface SiteDocument {
  schemaVersion: typeof SCHEMA_VERSION
  language: "pt-BR" | "en-US" | "es-ES"
  business: z.infer<typeof businessSchema>
  theme: Theme
  globals: { header: SiteNode; footer: SiteNode }
  pages: SitePage[]
}

/**
 * Schema completo do documento: valida cada árvore com o mesmo conjunto de
 * ids (únicos no documento inteiro), caminhos únicos e presença da home.
 */
export const siteDocumentSchema = rawDocumentSchema.transform((doc, ctx): SiteDocument => {
  const seen = new Set<string>()
  const tree = (value: unknown, root: SiteNode["type"], path: (string | number)[]): SiteNode => {
    const parsed = nodeTreeSchema(root, seen).safeParse(value)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: [...path, ...issue.path.map((p) => String(p))] })
      }
      return { id: "invalid", type: root, props: {} } as SiteNode
    }
    return parsed.data
  }

  const header = tree(doc.globals.header, "header", ["globals", "header"])
  const footer = tree(doc.globals.footer, "footer", ["globals", "footer"])
  const paths = new Set<string>()
  const pages = doc.pages.map((page, i) => {
    if (paths.has(page.path)) {
      ctx.addIssue({ code: "custom", message: `Caminho duplicado: ${page.path}.`, path: ["pages", i, "path"] })
    }
    paths.add(page.path)
    return { ...page, root: tree(page.root, "page", ["pages", i, "root"]) }
  })
  if (!paths.has("/")) {
    ctx.addIssue({ code: "custom", message: 'O site precisa de uma página inicial ("/").', path: ["pages"] })
  }
  return { ...doc, globals: { header, footer }, pages }
})

export type SiteDocumentIssue = { path: string; message: string }

/** Valida e normaliza um documento; nunca lança. */
export function parseSiteDocument(
  input: unknown,
): { ok: true; document: SiteDocument } | { ok: false; issues: SiteDocumentIssue[] } {
  const result = siteDocumentSchema.safeParse(input)
  if (result.success) return { ok: true, document: result.data }
  return {
    ok: false,
    issues: result.error.issues.slice(0, 50).map((i) => ({ path: i.path.join("."), message: i.message })),
  }
}
