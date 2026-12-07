import { analyzeReference, cssImports, stylesheetUrls, type ReferenceAnalysis } from "./analyze"
import { robotsAllows } from "./robots"
import { checkPublicUrl, FetchRefusal, safeGet } from "./safe-fetch"

/**
 * Lê UMA página pública indicada pelo usuário (e as folhas de estilo dela)
 * e devolve o estilo traduzido para tokens. Respeita o robots.txt do site;
 * não segue links, não baixa imagens, vídeos, fontes nem scripts.
 */

const PAGE_MAX = 3_000_000
const CSS_MAX_EACH = 1_500_000
const CSS_MAX_TOTAL = 4_000_000
const CSS_MAX_FILES = 12

export class ReferenceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ReferenceError"
  }
}

/** "exemplo.com.br" → "https://exemplo.com.br/". */
export function normalizeReferenceUrl(input: string): URL {
  const raw = input.trim()
  return checkPublicUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
}

async function robotsCheck(url: URL): Promise<void> {
  let res
  try {
    res = await safeGet(new URL("/robots.txt", url), { accept: [], maxBytes: 500_000, timeoutMs: 5000 })
  } catch (err) {
    if (err instanceof FetchRefusal && err.code === "too_large") return
    throw new ReferenceError("Não foi possível confirmar se o site permite leitura automática (robots.txt). Tente de novo mais tarde.")
  }
  if (res.status >= 500) throw new ReferenceError("Não foi possível confirmar se o site permite leitura automática (robots.txt). Tente de novo mais tarde.")
  if (res.status !== 200) return
  if (!robotsAllows(res.body, `${url.pathname}${url.search}`)) {
    throw new ReferenceError("Este site não permite leitura automática desta página (robots.txt). Escolha outro site de referência.")
  }
}

async function fetchCss(urls: URL[]): Promise<{ css: string[]; failed: number }> {
  const css: string[] = []
  let failed = 0
  let total = 0
  const queue = urls.slice(0, CSS_MAX_FILES)
  const seen = new Set(queue.map((u) => u.href))
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (total >= CSS_MAX_TOTAL) return
      try {
        const res = await safeGet(url, { accept: ["text/css", "text/plain"], maxBytes: CSS_MAX_EACH, timeoutMs: 6000 })
        if (res.status !== 200) {
          failed++
          continue
        }
        total += res.body.length
        css.push(res.body)
        for (const imp of cssImports(res.body, res.url)) {
          if (seen.size >= CSS_MAX_FILES + 6 || seen.has(imp.href)) continue
          seen.add(imp.href)
          queue.push(imp)
        }
      } catch {
        failed++
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { css, failed }
}

export async function fetchReference(input: string): Promise<ReferenceAnalysis & { url: URL }> {
  let url: URL
  try {
    url = normalizeReferenceUrl(input)
  } catch (err) {
    throw new ReferenceError(err instanceof FetchRefusal ? err.message : "Endereço inválido.")
  }
  try {
    await robotsCheck(url)
    const page = await safeGet(url, { accept: ["text/html", "application/xhtml+xml"], maxBytes: PAGE_MAX, timeoutMs: 10_000 })
    if (page.status === 401 || page.status === 403) throw new ReferenceError("O site recusou a leitura desta página (acesso restrito ou bloqueio de robôs).")
    if (page.status !== 200) throw new ReferenceError(`O site respondeu com erro (${String(page.status)}). Confira o endereço.`)
    // Redirecionou para outra página: confere o robots dela também.
    if (page.url.origin !== url.origin || page.url.pathname !== url.pathname) await robotsCheck(page.url)
    const { css, failed } = await fetchCss(stylesheetUrls(page.body, page.url))
    const analysis = analyzeReference({ url: page.url, html: page.body, css })
    if (failed > 0 && css.length === 0) analysis.warnings.push("As folhas de estilo do site não puderam ser lidas: cores e fontes podem não ser as dele.")
    return { ...analysis, url: page.url }
  } catch (err) {
    if (err instanceof ReferenceError) throw err
    if (err instanceof FetchRefusal) throw new ReferenceError(err.message)
    throw new ReferenceError("Não foi possível ler este site.")
  }
}
