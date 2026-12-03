import { z } from "zod"

/**
 * Diretrizes de geração (skills da agência). Ficam em generation_guidelines;
 * cada job recebe uma cópia das ativas no momento do pedido.
 */

export const GUIDELINE_LIMITS = {
  title: 120,
  description: 300,
  /** Por diretriz, em caracteres. */
  content: 50_000,
  /** Soma das diretrizes ativas da organização. */
  activeTotal: 60_000,
  perOrganization: 30,
  /** Tamanho máximo do arquivo enviado. */
  fileBytes: 200_000,
  filename: 200,
} as const

export const GUIDELINE_FILE_EXTENSIONS = [".md", ".markdown", ".txt"] as const

/** Cópia de uma diretriz no job (generation_jobs.guidelines). */
export const jobGuidelineSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(GUIDELINE_LIMITS.title),
  segments: z.array(z.string()).default([]),
  content: z.string().min(1).max(GUIDELINE_LIMITS.content),
})
export type JobGuideline = z.infer<typeof jobGuidelineSchema>

export const jobGuidelinesSchema = z.array(jobGuidelineSchema).max(GUIDELINE_LIMITS.perOrganization)

/** Diretrizes que valem para o segmento (lista vazia = todos os segmentos). */
export function guidelinesForSegment(guidelines: readonly JobGuideline[], segment: string | undefined): JobGuideline[] {
  return guidelines.filter((g) => g.segments.length === 0 || (segment !== undefined && g.segments.includes(segment)))
}

export interface ParsedSkillFile {
  /** `name` do frontmatter, quando houver. */
  name: string | null
  /** `description` do frontmatter, quando houver. */
  description: string | null
  /** Texto sem o frontmatter. */
  body: string
}

function unquote(value: string): string {
  const v = value.trim()
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    return v.slice(1, -1).replace(/\\"/g, '"').replace(/''/g, "'")
  }
  return v
}

/**
 * Lê um arquivo de skill em Markdown: frontmatter YAML simples opcional
 * (`---` ... `---`) com `name` e `description`, seguido do corpo. Só chaves de
 * primeiro nível com valor em uma linha ou em bloco (`>`/`|`) são entendidas;
 * o resto do frontmatter é ignorado. Nada é executado.
 */
export function parseSkillFile(raw: string): ParsedSkillFile {
  const text = (raw.startsWith("\uFEFF") ? raw.slice(1) : raw).replace(/\r\n?/g, "\n")
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text)
  if (!match) return { name: null, description: null, body: text.trim() }

  const fields: Record<string, string> = {}
  const lines = (match[1] ?? "").split("\n")
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const kv = /^([A-Za-z_][\w-]*):(.*)$/.exec(line)
    if (!kv) continue
    const key = (kv[1] ?? "").toLowerCase()
    const rest = (kv[2] ?? "").trim()
    if (rest === ">" || rest === "|" || rest === ">-" || rest === "|-") {
      const block: string[] = []
      while (i + 1 < lines.length && /^(\s+\S|\s*$)/.test(lines[i + 1] ?? "")) {
        i++
        block.push((lines[i] ?? "").trim())
      }
      fields[key] = rest.startsWith(">") ? block.filter(Boolean).join(" ") : block.join("\n").trim()
    } else {
      fields[key] = unquote(rest)
    }
  }
  const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null)
  return { name: clean(fields.name), description: clean(fields.description), body: text.slice(match[0].length).trim() }
}

/** Transforma `nome-da-skill` em um título legível. */
export function titleFromSkillName(name: string): string {
  const spaced = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : spaced
}

/** Nomes dos segmentos (mesma lista de SEGMENTS em steps.ts e do banco). */
export const SEGMENT_LABELS = {
  food: "Alimentação",
  beauty: "Beleza e estética",
  health: "Saúde",
  fitness: "Academias e esportes",
  automotive: "Automotivo",
  home_services: "Serviços para casa",
  professional_services: "Serviços profissionais",
  education: "Educação",
  retail: "Comércio",
  pets: "Pets",
  hospitality: "Hospedagem e turismo",
  events: "Eventos",
  other: "Outros",
} as const satisfies Record<string, string>

export type GuidelineSegment = keyof typeof SEGMENT_LABELS
export const GUIDELINE_SEGMENTS = Object.keys(SEGMENT_LABELS) as GuidelineSegment[]
