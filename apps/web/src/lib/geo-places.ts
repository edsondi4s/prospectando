import { z } from "zod"

/**
 * Locais de acesso para o globo das métricas. Visitas com coordenadas
 * (aproximadas, ~11 km) usam o próprio ponto; as antigas, só com país e
 * estado, caem na capital do estado (Brasil) ou no centro do país.
 */

const placeSchema = z.object({
  lat: z.number().min(-90).max(90).nullable(),
  lon: z.number().min(-180).max(180).nullable(),
  country: z.string().nullable(),
  region: z.string().nullable(),
  city: z.string().nullable(),
  visitors: z.number().int().min(0),
  live: z.number().int().min(0),
})

export interface GeoPlace {
  key: string
  lat: number
  lon: number
  label: string
  country: string | null
  visitors: number
  live: number
  /** Ponto aproximado (sem coordenadas, posicionado no estado ou país). */
  approximate: boolean
}

/** Capitais dos estados brasileiros (sigla do estado). */
const BR_STATES: Record<string, [number, number, string]> = {
  AC: [-9.97, -67.81, "Acre"], AL: [-9.67, -35.74, "Alagoas"], AP: [0.03, -51.07, "Amapá"], AM: [-3.12, -60.02, "Amazonas"],
  BA: [-12.97, -38.5, "Bahia"], CE: [-3.73, -38.52, "Ceará"], DF: [-15.79, -47.88, "Distrito Federal"], ES: [-20.32, -40.34, "Espírito Santo"],
  GO: [-16.68, -49.25, "Goiás"], MA: [-2.53, -44.3, "Maranhão"], MT: [-15.6, -56.1, "Mato Grosso"], MS: [-20.47, -54.62, "Mato Grosso do Sul"],
  MG: [-19.92, -43.94, "Minas Gerais"], PA: [-1.46, -48.5, "Pará"], PB: [-7.12, -34.86, "Paraíba"], PR: [-25.43, -49.27, "Paraná"],
  PE: [-8.05, -34.88, "Pernambuco"], PI: [-5.09, -42.8, "Piauí"], RJ: [-22.91, -43.17, "Rio de Janeiro"], RN: [-5.79, -35.21, "Rio Grande do Norte"],
  RS: [-30.03, -51.23, "Rio Grande do Sul"], RO: [-8.76, -63.9, "Rondônia"], RR: [2.82, -60.67, "Roraima"], SC: [-27.6, -48.55, "Santa Catarina"],
  SP: [-23.55, -46.63, "São Paulo"], SE: [-10.91, -37.07, "Sergipe"], TO: [-10.18, -48.33, "Tocantins"],
}

/** Centro aproximado dos países mais comuns (ISO 3166-1 alfa-2). */
const COUNTRIES: Record<string, [number, number]> = {
  BR: [-14.2, -51.9], PT: [39.4, -8.2], US: [39.8, -98.6], CA: [56.1, -106.3], MX: [23.6, -102.6], AR: [-38.4, -63.6], CL: [-35.7, -71.5],
  CO: [4.6, -74.1], PE: [-9.2, -75], UY: [-32.5, -55.8], PY: [-23.4, -58.4], BO: [-16.3, -63.6], VE: [6.4, -66.6], EC: [-1.8, -78.2],
  GB: [55.4, -3.4], IE: [53.4, -8.2], FR: [46.2, 2.2], ES: [40.5, -3.7], IT: [41.9, 12.6], DE: [51.2, 10.5], NL: [52.1, 5.3],
  BE: [50.5, 4.5], CH: [46.8, 8.2], AT: [47.5, 14.6], SE: [60.1, 18.6], NO: [60.5, 8.5], DK: [56.3, 9.5], FI: [61.9, 25.7],
  PL: [51.9, 19.1], RU: [61.5, 105.3], UA: [48.4, 31.2], TR: [38.9, 35.2], IL: [31, 34.9], AE: [23.4, 53.8], SA: [23.9, 45.1],
  IN: [20.6, 79], CN: [35.9, 104.2], JP: [36.2, 138.3], KR: [35.9, 127.8], SG: [1.35, 103.8], ID: [-0.8, 113.9], PH: [12.9, 121.8],
  AU: [-25.3, 133.8], NZ: [-40.9, 174.9], ZA: [-30.6, 22.9], AO: [-11.2, 17.9], MZ: [-18.7, 35.5], NG: [9.1, 8.7], EG: [26.8, 30.8],
  MA: [31.8, -7.1], CV: [16, -24], JM: [18.1, -77.3], CR: [9.7, -83.8], PA: [8.5, -80.8], DO: [18.7, -70.2], CU: [21.5, -77.8],
}

const regionNames = new Intl.DisplayNames(["pt-BR"], { type: "region" })

export function countryName(code: string): string {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

function labelOf(p: z.infer<typeof placeSchema>): string {
  const state = p.country === "BR" && p.region ? (BR_STATES[p.region]?.[2] ?? p.region) : p.region
  // Fora do Brasil a região costuma vir como código (ex.: "11" em Lisboa): só entra se for sigla em letras.
  const foreignRegion = p.region && /^[A-Z]{2,3}$/.test(p.region) ? p.region : null
  const parts = p.country === "BR" ? [p.city, p.region ?? state] : [p.city, foreignRegion, p.country ? countryName(p.country) : null]
  const text = parts.filter(Boolean).join(" · ")
  return text || (p.country ? countryName(p.country) : "Local desconhecido")
}

/** Converte a resposta de `site_places` em pontos do globo (somando os que caem no mesmo lugar). */
export function parsePlaces(raw: unknown): GeoPlace[] {
  const list = z.array(z.unknown()).safeParse(raw)
  if (!list.success) return []
  const byKey = new Map<string, GeoPlace>()
  for (const item of list.data) {
    const parsed = placeSchema.safeParse(item)
    if (!parsed.success || parsed.data.visitors === 0) continue
    const p = parsed.data
    let lat = p.lat
    let lon = p.lon
    let approximate = false
    if (lat === null || lon === null) {
      const fallback = (p.country === "BR" && p.region ? BR_STATES[p.region] : undefined) ?? (p.country ? COUNTRIES[p.country] : undefined)
      if (!fallback) continue
      ;[lat, lon] = fallback
      approximate = true
    }
    const key = `${lat.toFixed(1)},${lon.toFixed(1)}`
    const prev = byKey.get(key)
    if (prev) {
      prev.visitors += p.visitors
      prev.live += p.live
      prev.approximate &&= approximate
    } else {
      byKey.set(key, { key, lat, lon, label: labelOf(p), country: p.country, visitors: p.visitors, live: p.live, approximate })
    }
  }
  return [...byKey.values()].sort((a, b) => b.visitors - a.visitors)
}

/** Ângulos do globo (cobe) que deixam o ponto de frente para a câmera. */
export function anglesFor(lat: number, lon: number): { phi: number; theta: number } {
  return { phi: Math.PI - ((lon * Math.PI) / 180 - Math.PI / 2), theta: (lat * Math.PI) / 180 }
}
