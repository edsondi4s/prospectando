/**
 * Resumo do user agent para as métricas (tipo de tela, navegador e sistema).
 * O user agent completo nunca é gravado.
 */
export interface AgentSummary {
  device: "mobile" | "tablet" | "desktop"
  browser: string
  os: string
  bot: boolean
}

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp\/|embedly|monitor|curl|wget|python-requests|axios|go-http/i

export function summarizeUserAgent(ua: string): AgentSummary {
  const bot = !ua || BOT.test(ua)
  const tablet = /ipad|tablet|(android(?!.*mobile))|kindle|silk/i.test(ua)
  const mobile = !tablet && /mobi|iphone|ipod|android.*mobile|windows phone/i.test(ua)
  const os = /windows nt/i.test(ua)
    ? "Windows"
    : /iphone|ipad|ipod/i.test(ua)
      ? "iOS"
      : /android/i.test(ua)
        ? "Android"
        : /mac os x|macintosh/i.test(ua)
          ? "macOS"
          : /cros/i.test(ua)
            ? "ChromeOS"
            : /linux/i.test(ua)
              ? "Linux"
              : "Outro"
  const browser = /edg(e|a|ios)?\//i.test(ua)
    ? "Edge"
    : /opr\/|opera/i.test(ua)
      ? "Opera"
      : /samsungbrowser/i.test(ua)
        ? "Samsung Internet"
        : /fbav|fban|instagram/i.test(ua)
          ? "App da Meta"
          : /firefox|fxios/i.test(ua)
            ? "Firefox"
            : /chrome|crios/i.test(ua)
              ? "Chrome"
              : /safari/i.test(ua)
                ? "Safari"
                : "Outro"
  return { device: tablet ? "tablet" : mobile ? "mobile" : "desktop", browser, os, bot }
}

/**
 * Localização aproximada pelos cabeçalhos da borda (Vercel ou Cloudflare).
 * Sem esses cabeçalhos, fica em branco — nunca há consulta de IP a terceiros.
 */
function coord(v: string | null, max: number): string | null {
  if (!v || !/^-?\d{1,3}(\.\d+)?$/.test(v)) return null
  return Math.abs(Number(v)) <= max ? v : null
}

export function geoFromHeaders(h: Headers): { country: string | null; region: string | null; city: string | null; lat: string | null; lon: string | null } {
  const read = (...names: string[]) => {
    for (const name of names) {
      const v = h.get(name)
      if (v) {
        try {
          return decodeURIComponent(v).slice(0, 80)
        } catch {
          return v.slice(0, 80)
        }
      }
    }
    return null
  }
  const country = read("x-vercel-ip-country", "cf-ipcountry")
  return {
    country: country && /^[A-Za-z]{2}$/.test(country) && country.toUpperCase() !== "XX" ? country.toUpperCase() : null,
    region: read("x-vercel-ip-country-region", "cf-region-code"),
    city: read("x-vercel-ip-city", "cf-ipcity"),
    // Coordenadas aproximadas da cidade (o banco arredonda para ~11 km).
    lat: coord(read("x-vercel-ip-latitude", "cf-iplatitude"), 90),
    lon: coord(read("x-vercel-ip-longitude", "cf-iplongitude"), 180),
  }
}
