/** Variáveis aceitas nos modelos de proposta. */
export const PROPOSAL_VARIABLES = [
  { key: "cliente", label: "Nome do cliente (lead)" },
  { key: "link", label: "Link da prévia do site" },
  { key: "plano", label: "Nome do plano" },
  { key: "valor", label: "Valor do plano (ex.: R$ 99,90/mês)" },
  { key: "vendedor", label: "Seu nome" },
  { key: "empresa", label: "Nome da sua empresa" },
] as const

export type ProposalVariable = (typeof PROPOSAL_VARIABLES)[number]["key"]
export type ProposalValues = Partial<Record<ProposalVariable, string>>

/** Troca {{variavel}} pelo valor; variáveis desconhecidas ficam como estão, vazias somem. */
export function renderProposal(template: string, values: ProposalValues): string {
  return template
    .replace(/\{\{\s*([a-z]+)\s*\}\}/gi, (match, name: string) => {
      const key = name.toLowerCase() as ProposalVariable
      if (!PROPOSAL_VARIABLES.some((v) => v.key === key)) return match
      return values[key]?.trim() ?? ""
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

/** Texto da proposta → HTML seguro do e-mail (parágrafos e links https clicáveis). */
export function proposalHtml(text: string): string {
  const linkify = (line: string) =>
    escapeHtml(line).replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#2563eb">${url}</a>`)
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 16px">${block.split("\n").map(linkify).join("<br>")}</p>`)
    .join("")
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;max-width:560px">${paragraphs}</div>`
}

/**
 * Número brasileiro para o wa.me (só dígitos, com 55). Aceita E.164 ou o
 * número local com DDD; devolve null se não parecer um celular/telefone válido.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null
  let digits = phone.replace(/\D/g, "")
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`
  if (!/^\d{12,15}$/.test(digits)) return null
  return digits
}

/** Link que abre a conversa no WhatsApp com a mensagem pronta (o envio é feito pela pessoa). */
export function whatsappUrl(phone: string, text: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
}
