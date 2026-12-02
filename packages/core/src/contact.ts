/**
 * Normalização de contatos e URLs vindos de provedores externos.
 * Funções puras: usadas na prévia da prospecção e antes de persistir.
 */

/** Converte um telefone em formato internacional ("+55 11 99999-0001") para E.164. */
export function toE164(international: string | null | undefined): string | null {
  if (!international) return null
  const trimmed = international.trim()
  if (!trimmed.startsWith("+")) return null
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null
  return `+${digits}`
}

const SOCIAL_HOSTS = [
  "instagram.com",
  "facebook.com",
  "fb.com",
  "linktr.ee",
  "wa.me",
  "api.whatsapp.com",
  "tiktok.com",
  "linkedin.com",
  "youtube.com",
  "x.com",
  "twitter.com",
  "beacons.ai",
  "bio.link",
]

/** Aceita apenas URLs http(s) bem formadas; devolve a forma canônica ou null. */
export function normalizeWebsiteUrl(value: string | null | undefined): string | null {
  if (!value) return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null
  if (url.username || url.password) return null
  const normalized = url.toString()
  return normalized.length <= 2048 ? normalized : null
}

/** Indica se a "website" é na verdade um perfil social ou agregador de links. */
export function isSocialProfileUrl(value: string | null | undefined): boolean {
  const normalized = normalizeWebsiteUrl(value)
  if (!normalized) return false
  const host = new URL(normalized).hostname.replace(/^www\./, "").toLowerCase()
  return SOCIAL_HOSTS.some((social) => host === social || host.endsWith(`.${social}`))
}
