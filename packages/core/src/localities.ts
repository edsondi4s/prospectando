import { normalizeTerm } from "./niches"

/**
 * Localidades do Brasil para o autocomplete da região (sem chave):
 * - Municípios e estados: API de localidades do IBGE (servicodados.ibge.gov.br),
 *   baixada uma vez e mantida em memória; a busca enquanto se digita é local.
 * - CEP: ViaCEP (viacep.com.br), consultado só quando o CEP está completo.
 * O Nominatim não pode ser usado para autocomplete (política de uso da OSMF).
 */

export const IBGE_MUNICIPIOS_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado"
export const VIACEP_URL = "https://viacep.com.br/ws"

export const UFS = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
} as const

export type Uf = keyof typeof UFS
export const UF_LIST = Object.keys(UFS) as Uf[]

export function isUf(value: string): value is Uf {
  return Object.prototype.hasOwnProperty.call(UFS, value)
}

export interface CityLocality {
  kind: "city"
  ibge: number
  name: string
  uf: Uf
}

export interface StateLocality {
  kind: "state"
  uf: Uf
  name: string
}

export type Locality = CityLocality | StateLocality

interface IndexedLocality {
  item: Locality
  norm: string
}

export interface LocalityIndex {
  entries: IndexedLocality[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Lê a resposta "nivelada" do IBGE; itens malformados são ignorados. */
export function parseIbgeMunicipios(json: unknown): CityLocality[] {
  if (!Array.isArray(json)) throw new Error("Resposta inesperada do IBGE")
  const cities: CityLocality[] = []
  for (const raw of json) {
    if (!isRecord(raw)) continue
    const ibge = raw["municipio-id"]
    const name = raw["municipio-nome"]
    const uf = raw["UF-sigla"]
    if (typeof ibge !== "number" || !Number.isInteger(ibge) || typeof name !== "string" || typeof uf !== "string" || !isUf(uf)) continue
    if (name.length === 0 || name.length > 80) continue
    cities.push({ kind: "city", ibge, name, uf })
  }
  return cities
}

export function buildLocalityIndex(cities: CityLocality[]): LocalityIndex {
  const states: StateLocality[] = UF_LIST.map((uf) => ({ kind: "state", uf, name: UFS[uf] }))
  return {
    entries: [...states, ...cities].map((item) => ({ item, norm: normalizeTerm(item.name) })),
  }
}

/**
 * Busca local. Aceita "campinas", "campinas sp", "Campinas - SP", "SP" ou "são paulo".
 * Ordem: nome exato, começa com, palavra que começa com, contém; estados antes de
 * cidades no empate; depois ordem alfabética.
 */
export function searchLocalities(index: LocalityIndex, query: string, limit = 8): Locality[] {
  let q = normalizeTerm(query)
  if (!q) return []
  let ufFilter: Uf | null = null
  const parts = q.split(" ")
  const last = parts.at(-1)?.toUpperCase() ?? ""
  if (parts.length > 1 && isUf(last)) {
    ufFilter = last
    q = parts.slice(0, -1).join(" ")
  }
  const exactUf = q.length === 2 && isUf(q.toUpperCase()) ? (q.toUpperCase() as Uf) : null

  const scored: { item: Locality; rank: number }[] = []
  for (const { item, norm } of index.entries) {
    if (ufFilter && item.uf !== ufFilter) continue
    let rank: number
    if (exactUf && item.kind === "state" && item.uf === exactUf) rank = 0
    else if (norm === q) rank = 1
    else if (norm.startsWith(q)) rank = 2
    else if (norm.includes(` ${q}`)) rank = 3
    else if (q.length >= 3 && norm.includes(q)) rank = 4
    else continue
    scored.push({ item, rank: rank * 2 + (item.kind === "state" ? 0 : 1) })
  }
  scored.sort((a, b) => a.rank - b.rank || a.item.name.localeCompare(b.item.name, "pt-BR"))
  return scored.slice(0, limit).map((s) => s.item)
}

/** "05422-010", "05422010" ou "05.422-010" → "05422-010"; senão null. */
export function normalizeCep(value: string): string | null {
  const digits = value.replace(/\D/g, "")
  if (digits.length !== 8 || !/^\d{2}[.\s-]?\d{3}-?\d{3}$/.test(value.trim().replace(/\s/g, ""))) return null
  return `${digits.slice(0, 5)}-${digits.slice(5)}`
}

export interface CepInfo {
  cep: string
  street: string | null
  district: string | null
  city: string
  uf: Uf
  ibge: number | null
}

function str(value: unknown, max = 200): string | null {
  return typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null
}

export function parseViaCep(json: unknown): CepInfo | null {
  if (!isRecord(json) || json.erro) return null
  const cep = str(json.cep, 9)
  const city = str(json.localidade, 80)
  const uf = str(json.uf, 2)
  if (!cep || !city || !uf || !isUf(uf)) return null
  const ibge = Number(json.ibge)
  return {
    cep,
    street: str(json.logradouro),
    district: str(json.bairro, 120),
    city,
    uf,
    ibge: Number.isInteger(ibge) && ibge > 0 ? ibge : null,
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface LocalitiesClientOptions {
  userAgent: string
  fetch?: FetchLike
  timeoutMs?: number
  now?: () => number
}

export interface LocalitiesClient {
  search(query: string, limit?: number): Promise<Locality[]>
  lookupCep(cep: string): Promise<CepInfo | null>
}

const INDEX_TTL_MS = 24 * 60 * 60 * 1000
const CEP_CACHE_MAX = 1000

export function createLocalitiesClient(options: LocalitiesClientOptions): LocalitiesClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? 15_000
  const now = options.now ?? (() => Date.now())
  let index: { at: number; value: LocalityIndex } | null = null
  let loading: Promise<LocalityIndex> | null = null
  const cepCache = new Map<string, CepInfo | null>()

  async function getJson(url: string): Promise<unknown> {
    const response = await doFetch(url, {
      method: "GET",
      headers: { "User-Agent": options.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
  }

  async function loadIndex(): Promise<LocalityIndex> {
    if (index && now() - index.at < INDEX_TTL_MS) return index.value
    // Uma única carga em andamento por processo.
    loading ??= getJson(IBGE_MUNICIPIOS_URL)
      .then((json) => {
        const value = buildLocalityIndex(parseIbgeMunicipios(json))
        index = { at: now(), value }
        return value
      })
      .finally(() => {
        loading = null
      })
    try {
      return await loading
    } catch (error) {
      // IBGE fora do ar: mantém o índice antigo, se houver; senão só estados.
      if (index) return index.value
      throw error
    }
  }

  return {
    async search(query, limit = 8) {
      let idx: LocalityIndex
      try {
        idx = await loadIndex()
      } catch {
        idx = buildLocalityIndex([])
      }
      return searchLocalities(idx, query, limit)
    },
    async lookupCep(cep) {
      const normalized = normalizeCep(cep)
      if (!normalized) return null
      if (cepCache.has(normalized)) return cepCache.get(normalized) ?? null
      const info = parseViaCep(await getJson(`${VIACEP_URL}/${normalized.replace("-", "")}/json/`))
      if (cepCache.size >= CEP_CACHE_MAX) cepCache.delete(cepCache.keys().next().value as string)
      cepCache.set(normalized, info)
      return info
    },
  }
}
