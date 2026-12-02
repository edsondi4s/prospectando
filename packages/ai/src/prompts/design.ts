import { FONT_CATALOG, lintCopy, type FontId } from "@leadstudio/site-schema"
import type { PipelineState, StepOutput } from "../steps"

/**
 * Diretrizes de design e escrita da geração (texto próprio, versionado com os
 * prompts). Inspiradas em boas práticas de direção de arte e de UX: identidade
 * tirada do próprio negócio, ousadia concentrada em um só elemento, tipografia
 * deliberada e textos que dizem exatamente o que acontece.
 */

export const DESIGN_PRINCIPLES = `Direção de arte:
- A identidade nasce do próprio negócio: materiais, ambiente, ofício, vocabulário e clientes do segmento na cidade. Uma padaria, um escritório de advocacia e uma oficina devem parecer coisas diferentes.
- Concentre a ousadia em um só elemento (por exemplo a tipografia dos títulos ou uma cor marcante) e mantenha o resto calmo e disciplinado.
- Antes de responder, compare o plano com o que você faria para qualquer negócio parecido. Se alguma parte for a escolha padrão, troque por uma escolha feita para este negócio.
- Evite os padrões que denunciam páginas geradas automaticamente, a menos que as instruções do usuário peçam: fundo creme com título serifado e destaque terracota; fundo quase preto com um único destaque verde-limão ou vermelho vivo; tudo em cartões iguais com a mesma sombra e o mesmo arredondamento.
- Qualidade mínima sem anunciar: contraste de leitura AA, texto base confortável, hierarquia clara entre títulos e corpo.`

export const TYPOGRAPHY_PRINCIPLES = `Tipografia:
- Uma ou duas famílias. Se forem duas, que sejam claramente diferentes (ex.: serifada nos títulos e sem serifa no corpo); duas sem serifa parecidas não acrescentam nada.
- Escolha a fonte pelo caráter do negócio, não pelo hábito: Inter, Poppins e Montserrat em tudo são a escolha padrão.
- Serifadas pedem um pouco mais de entrelinha; use-as no corpo só quando o tom for de leitura calma.`

export const WRITING_PRINCIPLES = `Escrita:
- Escreva do ponto de vista de quem vai visitar o site, em linguagem simples e específica do negócio. Nada de frases que serviriam para qualquer empresa.
- Voz ativa e verbos claros. Botões dizem exatamente o que acontece: "Pedir orçamento", "Ligar para a padaria", "Ver serviços". Nunca "Saiba mais", "Clique aqui" ou "Enviar".
- Caixa normal (só a primeira letra maiúscula) em títulos, botões e rótulos; nada em caixa alta.
- Sem enfeites de template: nada de seta no fim do botão, itens unidos por ponto médio ("A · B · C"), rótulos "Palavra — fragmento" ou um rótulo pequeno acima de todo título. O campo eyebrow do hero fica vazio, a menos que traga informação real (ex.: o bairro ou a cidade).
- Não destaque uma única palavra do título com cor ou itálico; o título inteiro faz o trabalho.
- Numeração (01, 02, 03) só para sequências reais, como etapas de um atendimento.
- Cada texto tem uma função; corte o que for enfeite.`

/** Pontos de partida (não obrigatórios) para a escolha de fontes, por tipo de negócio. */
const TYPE_STARTING_POINTS: { match: RegExp; heading: FontId; body: FontId; why: string }[] = [
  { match: /padaria|confeit|cafe|doce|bolo/i, heading: "lora", body: "nunito", why: "calor artesanal com leitura amigável" },
  { match: /restaurante|bistro|gastronom|pizzaria|bar\b/i, heading: "playfair-display", body: "lato", why: "cardápio clássico, corpo neutro" },
  { match: /advoca|jurid|contab|consultor|imobili/i, heading: "source-serif-4", body: "source-sans-3", why: "sobriedade e confiança, família irmã" },
  { match: /clinica|odonto|dentist|medic|saude|fisio|psico|veterin/i, heading: "dm-sans", body: "dm-sans", why: "limpeza e clareza, uma só família" },
  { match: /academia|crossfit|esporte|luta|treino/i, heading: "oswald", body: "work-sans", why: "títulos condensados com energia" },
  { match: /oficina|mecanic|auto|pneu|funilaria/i, heading: "oswald", body: "source-sans-3", why: "robustez, leitura técnica" },
  { match: /salao|beleza|estetic|barbear|spa|manicure/i, heading: "playfair-display", body: "raleway", why: "elegância com leveza" },
  { match: /pet|creche|escola|infantil|brinquedo/i, heading: "nunito", body: "nunito", why: "formas arredondadas e acolhedoras" },
]

export function typographyHint(state: PipelineState): string {
  const text = [state.lead.category, state.lead.niche, state.segment?.segment, state.segment?.subsegment].filter(Boolean).join(" ")
  const hit = TYPE_STARTING_POINTS.find((t) => t.match.test(text))
  if (!hit) return "Sem ponto de partida sugerido para este segmento: escolha pelo caráter do negócio."
  return `Ponto de partida sugerido (pode mudar se tiver um motivo melhor): títulos ${FONT_CATALOG[hit.heading].label}, corpo ${FONT_CATALOG[hit.body].label}, ${hit.why}.`
}

// --- Verificações (cada string é um problema que volta para o modelo corrigir) -------

function rgb(hex: string): [number, number, number] {
  const v = Number.parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

function distance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a)
  const [r2, g2, b2] = rgb(b)
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2)
}

function hsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgb(hex).map((c) => c / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60
  return { h, s, l }
}

export function visualIdentityIssues(out: StepOutput<"visual_identity">, state: PipelineState): string[] {
  const issues: string[] = []
  const { heading, body } = out.typography
  if (heading !== body && FONT_CATALOG[heading].category === FONT_CATALOG[body].category) {
    issues.push(
      `typography: ${FONT_CATALOG[heading].label} e ${FONT_CATALOG[body].label} são da mesma categoria (${FONT_CATALOG[heading].category}). Use uma só família ou duas claramente diferentes.`,
    )
  }
  // Pedido explícito do usuário prevalece sobre os padrões a evitar.
  if (state.input.instructions?.trim()) return issues
  const { background, primary, accent } = out.colors
  if (distance(background, "#f4f1ea") < 20 && [primary, accent].some((c) => distance(c, "#d97757") < 45)) {
    issues.push("colors: fundo creme com destaque terracota é o padrão de páginas geradas automaticamente; escolha uma paleta tirada deste negócio.")
  }
  const bg = hsl(background)
  const neon = (c: string) => {
    const x = hsl(c)
    return x.s > 0.75 && x.l > 0.4 && ((x.h >= 70 && x.h <= 150) || x.h <= 15 || x.h >= 350)
  }
  if (bg.l < 0.08 && [primary, accent].some(neon)) {
    issues.push("colors: fundo quase preto com destaque neon é um padrão genérico; use uma paleta que venha do próprio negócio.")
  }
  return issues
}

type CopyOutput = StepOutput<"copywriting">

/** Caixa alta, botões vagos e enfeites de template nos textos gerados. */
export function copyIssues(out: CopyOutput): string[] {
  const issues: string[] = []
  const add = (where: string, text: string, role: "heading" | "action") => {
    for (const issue of lintCopy(text, role)) issues.push(`${where}: ${issue.message}`)
  }
  add("headerCta.label", out.headerCta.label, "action")
  out.pages.forEach((page, p) => {
    page.sections.forEach((section, i) => {
      const at = `pages[${p}].sections[${i}] (${section.kind})`
      const c = section.content as Record<string, unknown>
      for (const key of ["headline", "heading"]) if (typeof c[key] === "string") add(`${at}.${key}`, c[key], "heading")
      if (typeof c.eyebrow === "string" && c.eyebrow) add(`${at}.eyebrow`, c.eyebrow, "heading")
      for (const key of ["primaryCta", "cta"]) {
        const cta = c[key]
        if (cta && typeof cta === "object" && typeof (cta as { label?: unknown }).label === "string") {
          add(`${at}.${key}.label`, (cta as { label: string }).label, "action")
        }
      }
      if (Array.isArray(c.items)) {
        c.items.forEach((item: unknown, j: number) => {
          const title = item && typeof item === "object" ? (item as { title?: unknown }).title : undefined
          if (typeof title === "string") add(`${at}.items[${j}].title`, title, "heading")
        })
      }
    })
  })
  return issues
}
