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

/**
 * Telefone em formato livre (comum no OpenStreetMap) para E.164. Aceita formato
 * internacional ou nacional brasileiro ("(11) 3333-4444", "011 3333 4444"); quando
 * houver vários números separados por ";" ou "/", usa o primeiro válido.
 */
export function phoneToE164(value: string | null | undefined, defaultCountry = "55"): string | null {
  if (!value) return null
  for (const part of value.split(/[;/]|,(?=\s*[+(0-9])/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (trimmed.startsWith("+")) {
      const e164 = toE164(trimmed)
      if (e164) return e164
      continue
    }
    const digits = trimmed.replace(/\D/g, "").replace(/^0+/, "")
    // DDD (2) + número (8 ou 9) no Brasil.
    if (defaultCountry === "55" && (digits.length === 10 || digits.length === 11)) return `+55${digits}`
    if (digits.startsWith(defaultCountry) && digits.length >= 12 && digits.length <= 15) return `+${digits}`
  }
  return null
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
