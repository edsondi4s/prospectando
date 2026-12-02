import { normalizeWebsiteUrl, phoneToE164 } from "./contact"
import { computeOpportunityScore, type ScoreResult } from "./scoring"

/**
 * Prospecção com dados abertos do OpenStreetMap (sem chave de API).
 *
 * - Geocodificação da região: Nominatim (https://operations.osmfoundation.org/policies/nominatim/)
 *   — no máximo 1 requisição/s, User-Agent identificando o app, resultados em cache.
 * - Busca de empresas: Overpass API (https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances)
 *   — consultas pequenas (raio/bbox limitados, timeout e maxsize baixos, limite de resultados).
 * - Somente servidor. Hosts vêm da configuração do operador (padrão: instâncias públicas);
 *   o usuário nunca escolhe a URL. Termos do usuário entram na consulta escapados.
 * - Dados © colaboradores do OpenStreetMap, licença ODbL: a UI deve exibir a atribuição.
 */

export const DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter"
/**
 * Instâncias públicas usadas em sequência quando a anterior está sobrecarregada
 * (timeout, 429, 5xx). Com OVERPASS_URL configurado, só ela é usada.
 */
export const PUBLIC_OVERPASS_URLS = [
  DEFAULT_OVERPASS_URL,
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const
export const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org"
export const OSM_ATTRIBUTION = "© colaboradores do OpenStreetMap (ODbL)"
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright"

export const MAX_RADIUS_METERS = 50_000
/** Maior lado aceito para a área de uma região digitada (~130 km). Estados inteiros são recusados. */
export const MAX_REGION_SPAN_DEGREES = 1.2
export const MAX_RESULTS = 100
const OVERPASS_FETCH_LIMIT = 400

// --- Catálogo de nichos -----------------------------------------------------------

interface TagFilter {
  key: string
  values: string[]
  /** Filtro adicional em `cuisine` (ex.: pizzaria = restaurante + pizza). */
  cuisine?: string[]
}

export interface NicheEntry {
  label: string
  aliases: string[]
  filters: TagFilter[]
}

const FOOD = ["restaurant", "fast_food", "cafe"]

/** Termos em português → tags do OpenStreetMap. Aliases são comparados sem acentos. */
export const NICHE_CATALOG: readonly NicheEntry[] = [
  { label: "Padaria", aliases: ["padaria", "panificadora"], filters: [{ key: "shop", values: ["bakery"] }] },
  { label: "Confeitaria", aliases: ["confeitaria", "doceria", "doces", "bolos"], filters: [{ key: "shop", values: ["confectionery", "pastry"] }] },
  { label: "Restaurante", aliases: ["restaurante", "restaurantes"], filters: [{ key: "amenity", values: ["restaurant"] }] },
  { label: "Pizzaria", aliases: ["pizzaria", "pizza"], filters: [{ key: "amenity", values: FOOD, cuisine: ["pizza"] }] },
  { label: "Hamburgueria", aliases: ["hamburgueria", "hamburguer", "burger"], filters: [{ key: "amenity", values: FOOD, cuisine: ["burger"] }] },
  { label: "Restaurante japonês", aliases: ["japones", "sushi", "temakeria"], filters: [{ key: "amenity", values: FOOD, cuisine: ["sushi", "japanese"] }] },
  { label: "Lanchonete", aliases: ["lanchonete", "lanches", "fast food"], filters: [{ key: "amenity", values: ["fast_food"] }] },
  { label: "Cafeteria", aliases: ["cafeteria", "cafe"], filters: [{ key: "amenity", values: ["cafe"] }] },
  { label: "Bar", aliases: ["bar", "bares", "boteco", "pub"], filters: [{ key: "amenity", values: ["bar", "pub"] }] },
  { label: "Sorveteria", aliases: ["sorveteria", "sorvete", "acaiteria", "acai"], filters: [{ key: "amenity", values: ["ice_cream"] }] },
  { label: "Açougue", aliases: ["acougue", "casa de carnes"], filters: [{ key: "shop", values: ["butcher"] }] },
  { label: "Mercado", aliases: ["mercado", "supermercado", "mercearia", "minimercado"], filters: [{ key: "shop", values: ["supermarket", "convenience", "greengrocer"] }] },
  { label: "Hortifrúti", aliases: ["hortifruti", "sacolao", "quitanda"], filters: [{ key: "shop", values: ["greengrocer"] }] },
  { label: "Academia", aliases: ["academia", "crossfit", "pilates", "musculacao"], filters: [{ key: "leisure", values: ["fitness_centre", "sports_centre"] }] },
  { label: "Salão de beleza", aliases: ["salao de beleza", "salao", "cabeleireiro", "cabeleireira", "cabelo"], filters: [{ key: "shop", values: ["hairdresser", "beauty"] }] },
  { label: "Barbearia", aliases: ["barbearia", "barbeiro"], filters: [{ key: "shop", values: ["hairdresser"] }] },
  { label: "Estética", aliases: ["estetica", "manicure", "unhas", "depilacao", "sobrancelha"], filters: [{ key: "shop", values: ["beauty", "cosmetics"] }] },
  { label: "Clínica odontológica", aliases: ["dentista", "odontologia", "odontologica", "odontologico"], filters: [{ key: "amenity", values: ["dentist"] }, { key: "healthcare", values: ["dentist"] }] },
  { label: "Clínica médica", aliases: ["clinica", "medico", "consultorio"], filters: [{ key: "amenity", values: ["clinic", "doctors"] }, { key: "healthcare", values: ["clinic", "doctor"] }] },
  { label: "Fisioterapia", aliases: ["fisioterapia", "fisioterapeuta"], filters: [{ key: "healthcare", values: ["physiotherapist"] }] },
  { label: "Psicologia", aliases: ["psicologo", "psicologa", "psicologia", "terapia"], filters: [{ key: "healthcare", values: ["psychotherapist"] }] },
  { label: "Farmácia", aliases: ["farmacia", "drogaria"], filters: [{ key: "amenity", values: ["pharmacy"] }] },
  { label: "Ótica", aliases: ["otica", "oculos"], filters: [{ key: "shop", values: ["optician"] }] },
  { label: "Pet shop", aliases: ["pet shop", "petshop", "pet", "banho e tosa"], filters: [{ key: "shop", values: ["pet", "pet_grooming"] }] },
  { label: "Veterinário", aliases: ["veterinario", "veterinaria", "clinica veterinaria"], filters: [{ key: "amenity", values: ["veterinary"] }] },
  { label: "Oficina mecânica", aliases: ["oficina", "mecanica", "mecanico", "auto center"], filters: [{ key: "shop", values: ["car_repair", "tyres"] }] },
  { label: "Autopeças", aliases: ["autopecas", "auto pecas"], filters: [{ key: "shop", values: ["car_parts"] }] },
  { label: "Lava-rápido", aliases: ["lava rapido", "lava jato", "lavajato", "estetica automotiva"], filters: [{ key: "amenity", values: ["car_wash"] }] },
  { label: "Autoescola", aliases: ["autoescola", "auto escola", "cfc"], filters: [{ key: "amenity", values: ["driving_school"] }] },
  { label: "Hotel", aliases: ["hotel", "hoteis"], filters: [{ key: "tourism", values: ["hotel", "motel"] }] },
  { label: "Pousada", aliases: ["pousada", "hostel", "hospedagem"], filters: [{ key: "tourism", values: ["guest_house", "hostel"] }] },
  { label: "Imobiliária", aliases: ["imobiliaria", "corretor", "imoveis"], filters: [{ key: "office", values: ["estate_agent"] }, { key: "shop", values: ["estate_agent"] }] },
  { label: "Advocacia", aliases: ["advogado", "advogada", "advocacia", "escritorio de advocacia"], filters: [{ key: "office", values: ["lawyer"] }] },
  { label: "Contabilidade", aliases: ["contabilidade", "contador", "contabil"], filters: [{ key: "office", values: ["accountant", "tax_advisor"] }] },
  { label: "Arquitetura", aliases: ["arquiteto", "arquitetura"], filters: [{ key: "office", values: ["architect"] }] },
  { label: "Escola", aliases: ["escola", "colegio"], filters: [{ key: "amenity", values: ["school", "kindergarten"] }] },
  { label: "Curso de idiomas", aliases: ["idiomas", "curso de ingles", "ingles", "escola de idiomas"], filters: [{ key: "amenity", values: ["language_school"] }] },
  { label: "Floricultura", aliases: ["floricultura", "flores"], filters: [{ key: "shop", values: ["florist"] }] },
  { label: "Papelaria", aliases: ["papelaria"], filters: [{ key: "shop", values: ["stationery"] }] },
  { label: "Gráfica", aliases: ["grafica", "copiadora", "impressao"], filters: [{ key: "shop", values: ["copyshop"] }, { key: "craft", values: ["printer"] }] },
  { label: "Loja de roupas", aliases: ["roupas", "loja de roupas", "moda", "boutique"], filters: [{ key: "shop", values: ["clothes", "boutique"] }] },
  { label: "Calçados", aliases: ["calcados", "sapataria", "sapatos"], filters: [{ key: "shop", values: ["shoes"] }] },
  { label: "Joalheria", aliases: ["joalheria", "joias", "relojoaria"], filters: [{ key: "shop", values: ["jewelry", "watches"] }] },
  { label: "Móveis", aliases: ["moveis", "loja de moveis", "decoracao"], filters: [{ key: "shop", values: ["furniture", "interior_decoration"] }] },
  { label: "Material de construção", aliases: ["material de construcao", "construcao", "ferragens", "ferragem"], filters: [{ key: "shop", values: ["hardware", "doityourself", "trade"] }] },
  { label: "Marcenaria", aliases: ["marcenaria", "marceneiro"], filters: [{ key: "craft", values: ["carpenter", "joiner"] }] },
  { label: "Eletricista", aliases: ["eletricista"], filters: [{ key: "craft", values: ["electrician"] }] },
  { label: "Encanador", aliases: ["encanador", "hidraulica"], filters: [{ key: "craft", values: ["plumber"] }] },
  { label: "Lavanderia", aliases: ["lavanderia"], filters: [{ key: "shop", values: ["laundry", "dry_cleaning"] }] },
  { label: "Estúdio de tatuagem", aliases: ["tatuagem", "tattoo", "piercing"], filters: [{ key: "shop", values: ["tattoo"] }] },
  { label: "Loja de celulares", aliases: ["celular", "celulares", "assistencia tecnica"], filters: [{ key: "shop", values: ["mobile_phone", "electronics", "computer"] }] },
]

/** Chaves que identificam um estabelecimento comercial ou de serviço no OSM. */
const BUSINESS_KEYS = ["shop", "amenity", "craft", "office", "healthcare", "tourism", "leisure"] as const

export function normalizeTerm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Nichos do catálogo citados no termo digitado (comparação por palavras inteiras, sem acentos). */
export function matchNiches(keyword: string): NicheEntry[] {
  const term = ` ${normalizeTerm(keyword)} `
  return NICHE_CATALOG.filter((entry) => entry.aliases.some((alias) => term.includes(` ${alias} `)))
}

// --- Construção segura da consulta ---------------------------------------------------

const ACCENT_CLASSES: Record<string, string> = {
  a: "[aáàâãä]",
  e: "[eéèêë]",
  i: "[iíìîï]",
  o: "[oóòôõö]",
  u: "[uúùûü]",
  c: "[cç]",
}

/**
 * Converte o termo do usuário em uma regex segura para o Overpass: somente letras,
 * dígitos e espaços sobrevivem; vogais e "c" aceitam variantes acentuadas.
 */
export function accentInsensitivePattern(keyword: string): string | null {
  const clean = normalizeTerm(keyword)
  if (clean.length < 3) return null
  return clean
    .split("")
    .map((ch) => (ch === " " ? "[ -]" : (ACCENT_CLASSES[ch] ?? ch)))
    .join("")
}

/** Valores de tag vêm só do catálogo, mas são validados mesmo assim. */
function safeTagToken(value: string): string {
  if (!/^[a-z0-9_:]+$/.test(value)) throw new Error(`tag inválida: ${value}`)
  return value
}

export type SearchArea =
  | { kind: "around"; latitude: number; longitude: number; radiusMeters: number }
  | { kind: "bbox"; south: number; west: number; north: number; east: number }

function coord(n: number): string {
  if (!Number.isFinite(n)) throw new Error("coordenada inválida")
  return n.toFixed(6)
}

export function areaFilter(area: SearchArea): string {
  if (area.kind === "around") {
    const radius = Math.round(Math.min(Math.max(area.radiusMeters, 100), MAX_RADIUS_METERS))
    return `(around:${radius},${coord(area.latitude)},${coord(area.longitude)})`
  }
  return `(${coord(area.south)},${coord(area.west)},${coord(area.north)},${coord(area.east)})`
}

/**
 * Consulta Overpass. Desempenho importa: filtros por valor exato usam o índice de
 * tags e a área é aplicada junto; regex no nome NÃO pode ser o primeiro filtro (o
 * Overpass varreria o índice global de nomes). Por isso a busca pelo nome só roda
 * quando o termo não é um nicho do catálogo, e apenas sobre estabelecimentos já
 * restritos à área.
 */
export function buildOverpassQuery(keyword: string, area: SearchArea): string {
  const where = areaFilter(area)
  const header = `[out:json][timeout:25][maxsize:33554432];`
  const footer = `out center tags qt ${OVERPASS_FETCH_LIMIT};`
  const niches = matchNiches(keyword)

  if (niches.length > 0) {
    const statements: string[] = []
    for (const entry of niches) {
      for (const filter of entry.filters) {
        const cuisine = filter.cuisine ? `["cuisine"~"${filter.cuisine.map(safeTagToken).join("|")}"]` : ""
        for (const value of filter.values) {
          statements.push(`nwr["${safeTagToken(filter.key)}"="${safeTagToken(value)}"]${cuisine}["name"]${where};`)
        }
      }
    }
    return `${header}(${[...new Set(statements)].join("")});${footer}`
  }

  const pattern = accentInsensitivePattern(keyword)
  if (!pattern) throw new OsmError("invalid_request", "Termo de busca muito curto.")
  const businesses = BUSINESS_KEYS.map((key) => `nwr["${key}"]["name"]${where};`).join("")
  return `${header}(${businesses})->.biz;nwr.biz["name"~"${pattern}",i];${footer}`
}

// --- Resultado -----------------------------------------------------------------------

export interface OsmCandidate {
  /** Identificador estável no OSM: "node/123", "way/456" ou "relation/789". */
  placeId: string
  name: string
  address: string | null
  city: string | null
  state: string | null
  latitude: number | null
  longitude: number | null
  websiteUrl: string | null
  phoneE164: string | null
  phoneDisplay: string | null
  email: string | null
  category: string | null
  primaryType: string | null
  openingHours: string | null
  osmUrl: string
  score: ScoreResult
}

export interface OsmSearchResult {
  places: OsmCandidate[]
  /** Total encontrado antes do corte em MAX_RESULTS. */
  total: number
  discarded: number
  /** Nome legível da região usada (quando veio de texto). */
  regionLabel: string | null
}

export type OsmErrorCode =
  | "invalid_request"
  | "region_not_found"
  | "region_too_large"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "invalid_response"

export class OsmError extends Error {
  constructor(
    readonly code: OsmErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message)
    this.name = "OsmError"
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function str(value: unknown, max = 512): string | null {
  return typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
  return null
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i

function firstEmail(value: string | null): string | null {
  if (!value) return null
  for (const part of value.split(/[;,\s]+/)) {
    const candidate = part.trim().replace(/^mailto:/i, "")
    if (candidate.length <= 254 && EMAIL_RE.test(candidate)) return candidate.toLowerCase()
  }
  return null
}

function socialUrl(value: string | null, host: string): string | null {
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return normalizeWebsiteUrl(value)
  const handle = value.replace(/^@/, "").trim()
  return /^[A-Za-z0-9_.-]{1,60}$/.test(handle) ? `https://${host}/${handle}` : null
}

/** Site próprio tem prioridade; perfis sociais entram como "apenas rede social". */
function websiteFrom(tags: Record<string, unknown>): string | null {
  const own = [tags.website, tags["contact:website"], tags.url]
    .map((v) => normalizeWebsiteUrl(str(v, 2048)?.split(";")[0]))
    .find((v) => v !== null)
  if (own) return own
  return (
    socialUrl(str(tags["contact:instagram"], 200), "instagram.com") ??
    socialUrl(str(tags["contact:facebook"], 200), "facebook.com") ??
    null
  )
}

function categoryFrom(tags: Record<string, unknown>): { category: string | null; primaryType: string | null } {
  for (const entry of NICHE_CATALOG) {
    for (const filter of entry.filters) {
      const value = str(tags[filter.key], 80)
      if (!value || !filter.values.includes(value)) continue
      if (filter.cuisine && !filter.cuisine.some((c) => (str(tags.cuisine, 200) ?? "").split(";").includes(c))) continue
      return { category: entry.label, primaryType: `${filter.key}=${value}` }
    }
  }
  for (const key of BUSINESS_KEYS) {
    const value = str(tags[key], 80)
    if (value) return { category: value.replaceAll("_", " "), primaryType: `${key}=${value}` }
  }
  return { category: null, primaryType: null }
}

const OSM_TYPES = ["node", "way", "relation"] as const

export interface RegionContext {
  city: string | null
  state: string | null
}

export function parseElement(raw: unknown, region: RegionContext = { city: null, state: null }): OsmCandidate | null {
  if (!isRecord(raw) || !isRecord(raw.tags)) return null
  const type = OSM_TYPES.find((t) => t === raw.type)
  const id = num(raw.id)
  const tags = raw.tags
  const name = str(tags.name, 200)
  if (!type || id === null || !Number.isInteger(id) || id <= 0 || !name) return null
  // Estabelecimentos desativados ou vagos no OSM.
  if (tags.shop === "vacant" || tags["disused:shop"] || tags["disused:amenity"]) return null

  const point = type === "node" ? raw : isRecord(raw.center) ? raw.center : null
  const lat = point ? num(point.lat) : null
  const lon = point ? num(point.lon) : null
  const validCoords = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180

  const street = str(tags["addr:street"], 200)
  const number = str(tags["addr:housenumber"], 20)
  const suburb = str(tags["addr:suburb"], 120) ?? str(tags["addr:neighbourhood"], 120)
  const fullAddress = str(tags["addr:full"], 400)
  const address = fullAddress ?? (street ? [number ? `${street}, ${number}` : street, suburb].filter(Boolean).join(" - ") : null)

  const phoneRaw = str(tags.phone, 120) ?? str(tags["contact:phone"], 120) ?? str(tags["contact:mobile"], 120)
  const phoneE164 = phoneToE164(phoneRaw)
  const websiteUrl = websiteFrom(tags)
  const email = firstEmail(str(tags.email, 254) ?? str(tags["contact:email"], 254))
  const { category, primaryType } = categoryFrom(tags)
  const placeId = `${type}/${id}`

  return {
    placeId,
    name,
    address: address ? address.slice(0, 400) : null,
    city: str(tags["addr:city"], 120) ?? region.city,
    state: str(tags["addr:state"], 80) ?? region.state,
    latitude: validCoords ? lat : null,
    longitude: validCoords ? lon : null,
    websiteUrl,
    phoneE164,
    phoneDisplay: phoneRaw ? (phoneRaw.split(/[;/]/)[0] ?? "").trim().slice(0, 40) : null,
    email,
    category,
    primaryType,
    openingHours: str(tags.opening_hours, 255),
    osmUrl: `https://www.openstreetmap.org/${placeId}`,
    score: computeOpportunityScore({
      websiteUrl,
      hasPhone: phoneE164 !== null,
      hasEmail: email !== null,
      hasAddress: address !== null,
    }),
  }
}

function distanceSq(a: { latitude: number | null; longitude: number | null }, lat: number, lon: number): number {
  if (a.latitude === null || a.longitude === null) return Number.POSITIVE_INFINITY
  const dy = a.latitude - lat
  const dx = (a.longitude - lon) * Math.cos((lat * Math.PI) / 180)
  return dx * dx + dy * dy
}

export function parseOverpassResponse(
  json: unknown,
  options: { center?: { latitude: number; longitude: number } | undefined; region?: RegionContext } = {},
): Omit<OsmSearchResult, "regionLabel"> {
  if (!isRecord(json) || !Array.isArray(json.elements)) throw new OsmError("invalid_response", "Resposta inesperada do Overpass")
  const seen = new Set<string>()
  const places: OsmCandidate[] = []
  let discarded = 0
  for (const raw of json.elements) {
    const parsed = parseElement(raw, options.region)
    if (!parsed) {
      discarded += 1
      continue
    }
    if (seen.has(parsed.placeId)) continue
    seen.add(parsed.placeId)
    places.push(parsed)
  }
  const center = options.center
  // Mais promissores primeiro; empate decidido pela distância ao centro.
  places.sort((a, b) => b.score.score - a.score.score || (center ? distanceSq(a, center.latitude, center.longitude) - distanceSq(b, center.latitude, center.longitude) : 0))
  return { places: places.slice(0, MAX_RESULTS), total: places.length, discarded }
}

// --- Geocodificação (Nominatim) ------------------------------------------------------

export interface GeocodedRegion {
  label: string
  latitude: number
  longitude: number
  bbox: { south: number; west: number; north: number; east: number }
  city: string | null
  state: string | null
}

export function parseNominatimResponse(json: unknown): GeocodedRegion | null {
  if (!Array.isArray(json)) throw new OsmError("invalid_response", "Resposta inesperada do Nominatim")
  const first: unknown = json[0]
  if (!isRecord(first)) return null
  const lat = num(first.lat)
  const lon = num(first.lon)
  const box = Array.isArray(first.boundingbox) ? first.boundingbox.map(num) : []
  const [south, north, west, east] = box
  if (lat === null || lon === null || south == null || north == null || west == null || east == null) return null
  const address = isRecord(first.address) ? first.address : {}
  const iso = str(address["ISO3166-2-lvl4"], 10)
  return {
    label: str(first.display_name, 300) ?? "",
    latitude: lat,
    longitude: lon,
    bbox: { south, west, north, east },
    city: str(address.city, 120) ?? str(address.town, 120) ?? str(address.village, 120) ?? str(address.municipality, 120),
    state: iso?.startsWith("BR-") ? iso.slice(3) : str(address.state, 80),
  }
}

// --- Cliente -------------------------------------------------------------------------

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface OsmClientOptions {
  /** Identifica a aplicação, exigido pelas políticas de uso do OSM. */
  userAgent: string
  overpassUrl?: string
  nominatimUrl?: string
  fetch?: FetchLike
  timeoutMs?: number
  /** Intervalo mínimo entre chamadas ao Nominatim (padrão 1100 ms, política: 1/s). */
  nominatimIntervalMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export interface OsmSearchParams {
  keyword: string
  region?: string | undefined
  center?: { latitude: number; longitude: number } | undefined
  radiusMeters?: number | undefined
}

export interface OsmClient {
  search(params: OsmSearchParams): Promise<OsmSearchResult>
  geocode(region: string): Promise<GeocodedRegion | null>
}

function requireHttps(url: string, label: string): string {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error(`${label} deve ser uma URL https`)
  return parsed.toString().replace(/\/$/, "")
}

const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000
const GEOCODE_CACHE_MAX = 500

export function createOsmClient(options: OsmClientOptions): OsmClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? 30_000
  const overpassUrls = options.overpassUrl
    ? [requireHttps(options.overpassUrl, "OVERPASS_URL")]
    : PUBLIC_OVERPASS_URLS.map((url) => requireHttps(url, "OVERPASS_URL"))
  const nominatimUrl = requireHttps(options.nominatimUrl ?? DEFAULT_NOMINATIM_URL, "NOMINATIM_URL")
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const interval = options.nominatimIntervalMs ?? 1100
  const cache = new Map<string, { at: number; value: GeocodedRegion | null }>()
  let nominatimQueue: Promise<unknown> = Promise.resolve()
  let lastNominatim = Number.NEGATIVE_INFINITY

  async function request(url: string, init: RequestInit, service: string): Promise<unknown> {
    let response: Response
    try {
      response = await doFetch(url, {
        ...init,
        headers: { "User-Agent": options.userAgent, Accept: "application/json", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      })
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
      throw new OsmError(timedOut ? "timeout" : "unavailable", `${service}: ${error instanceof Error ? error.message : "falha de rede"}`)
    }
    if (!response.ok) {
      const code: OsmErrorCode =
        response.status === 400 ? "invalid_request" : response.status === 429 || response.status === 403 || response.status === 629 ? "rate_limited" : response.status === 504 ? "timeout" : "unavailable"
      throw new OsmError(code, `${service} respondeu ${response.status}`, response.status)
    }
    try {
      return await response.json()
    } catch {
      throw new OsmError("invalid_response", `${service}: resposta não é JSON`, response.status)
    }
  }

  async function geocode(region: string): Promise<GeocodedRegion | null> {
    const key = normalizeTerm(region)
    if (!key) return null
    const hit = cache.get(key)
    if (hit && now() - hit.at < GEOCODE_TTL_MS) return hit.value

    // Serializa as chamadas do processo e respeita 1 requisição/s.
    const run = nominatimQueue.then(async () => {
      const wait = lastNominatim + interval - now()
      if (wait > 0) await sleep(wait)
      lastNominatim = now()
      const params = new URLSearchParams({
        q: region,
        format: "jsonv2",
        limit: "1",
        countrycodes: "br",
        addressdetails: "1",
        featureType: "settlement",
        "accept-language": "pt-BR",
      })
      return parseNominatimResponse(await request(`${nominatimUrl}/search?${params.toString()}`, { method: "GET" }, "Nominatim"))
    })
    nominatimQueue = run.catch(() => undefined)
    const value = await run
    if (cache.size >= GEOCODE_CACHE_MAX) cache.delete(cache.keys().next().value as string)
    cache.set(key, { at: now(), value })
    return value
  }

  return {
    geocode,
    async search(params) {
      let area: SearchArea
      let center: { latitude: number; longitude: number } | undefined
      let regionCtx: RegionContext = { city: null, state: null }
      let regionLabel: string | null = null

      if (params.center) {
        center = params.center
        area = { kind: "around", ...params.center, radiusMeters: params.radiusMeters ?? 5_000 }
      } else if (params.region?.trim()) {
        const found = await geocode(params.region.trim())
        if (!found) throw new OsmError("region_not_found", "Região não encontrada")
        const { bbox } = found
        if (bbox.north - bbox.south > MAX_REGION_SPAN_DEGREES || bbox.east - bbox.west > MAX_REGION_SPAN_DEGREES) {
          throw new OsmError("region_too_large", "Região muito ampla")
        }
        area = { kind: "bbox", ...bbox }
        center = { latitude: found.latitude, longitude: found.longitude }
        regionCtx = { city: found.city, state: found.state }
        regionLabel = found.label
      } else {
        throw new OsmError("invalid_request", "Informe a região ou o centro da busca")
      }

      const body = new URLSearchParams({ data: buildOverpassQuery(params.keyword, area) }).toString()
      let lastError: OsmError | null = null
      for (const url of overpassUrls) {
        try {
          const json = await request(
            url,
            { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
            "Overpass",
          )
          if (isRecord(json) && typeof json.remark === "string" && /timed out|out of memory/i.test(json.remark)) {
            throw new OsmError("timeout", "A busca demorou demais")
          }
          return { ...parseOverpassResponse(json, { center, region: regionCtx }), regionLabel }
        } catch (error) {
          // Instância sobrecarregada ou fora do ar: tenta a próxima. Erros da consulta não.
          if (error instanceof OsmError && (error.code === "invalid_request" || error.code === "invalid_response")) throw error
          lastError = error instanceof OsmError ? error : new OsmError("unavailable", "Overpass indisponível")
        }
      }
      throw lastError ?? new OsmError("unavailable", "Overpass indisponível")
    },
  }
}
