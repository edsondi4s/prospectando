/**
 * Regras de escrita para interfaces, usadas pela geração (reparo) e pela auditoria.
 * Detectam os vícios mais comuns de páginas geradas por modelo: caixa alta,
 * rótulos de botão vagos e "enfeites" tipográficos que não carregam informação.
 */

/** Rótulos que não dizem o que acontece ao clicar. */
const GENERIC_ACTION_LABELS = new Set([
  "saiba mais",
  "clique aqui",
  "clique",
  "enviar",
  "submit",
  "ver mais",
  "veja mais",
  "confira",
  "acesse",
  "aqui",
  "learn more",
  "click here",
  "read more",
  "más información",
  "haz clic aquí",
])

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Rótulo de ação vago ("Saiba mais", "Clique aqui", "Enviar"…). */
export function isGenericActionLabel(label: string): boolean {
  const n = normalize(label)
  return GENERIC_ACTION_LABELS.has(n) || [...GENERIC_ACTION_LABELS].some((g) => n === `${g} agora`)
}

/** Texto em caixa alta com ao menos duas palavras de 3+ letras (siglas isoladas são aceitas). */
export function isAllCaps(text: string): boolean {
  const words = text.match(/\p{L}{3,}/gu) ?? []
  if (words.length < 2) return false
  return words.every((w) => w === w.toLocaleUpperCase("pt-BR") && w !== w.toLocaleLowerCase("pt-BR"))
}

/**
 * Enfeites de "template": seta anexada ao rótulo, metadados unidos por ponto
 * médio ("A · B · C") e rótulos "PALAVRA — fragmento".
 */
export function templateChrome(text: string): string | null {
  if (/[→➔➜»]\s*$/.test(text.trim())) return "seta anexada ao texto"
  if ((text.match(/ · /g) ?? []).length >= 1) return "itens unidos por ponto médio (·)"
  if (/^\S+\s+[—–]\s+\S/.test(text.trim()) && text.trim().split(/\s+/).length <= 6) return "rótulo no formato \"palavra — fragmento\""
  return null
}

export interface CopyLintIssue {
  rule: "copy.all_caps" | "copy.generic_action" | "copy.template_chrome"
  message: string
}

/** Verifica um texto conforme o papel dele (título, rótulo de ação ou texto corrido). */
export function lintCopy(text: string, role: "heading" | "action" | "body"): CopyLintIssue[] {
  const issues: CopyLintIssue[] = []
  if (!text.trim()) return issues
  if (role !== "body" && isAllCaps(text)) {
    issues.push({ rule: "copy.all_caps", message: `"${text}" está em caixa alta; use caixa normal (só a primeira letra maiúscula).` })
  }
  if (role === "action" && isGenericActionLabel(text)) {
    issues.push({
      rule: "copy.generic_action",
      message: `"${text}" não diz o que acontece ao clicar; use um verbo com o resultado (ex.: "Pedir orçamento", "Ligar para a loja").`,
    })
  }
  if (role !== "body") {
    const chrome = templateChrome(text)
    if (chrome) issues.push({ rule: "copy.template_chrome", message: `"${text}" usa ${chrome}; escreva o texto sem esse enfeite.` })
  }
  return issues
}
