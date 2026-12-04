import type { StockImage, StockProvider, StockVideo } from "@leadstudio/site-schema"

/**
 * Contrato comum dos bancos de mídia licenciada (Pexels, Unsplash, Pixabay).
 * Só APIs oficiais, com a chave do servidor; nada de scraping.
 *
 * A busca devolve "candidatos" (prévia temporária para mostrar ao usuário).
 * A escolha (`pick*`) devolve a mídia final do documento: no Unsplash, avisa
 * o download (exigência da API); no Pixabay, copia o arquivo para o Storage
 * (a API não permite usar os links dela de forma permanente).
 */

export class MediaError extends Error {
  constructor(
    readonly code: "auth" | "rate_limited" | "unavailable" | "invalid_response" | "not_found",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = "MediaError"
  }
}

interface HitBase {
  provider: StockProvider
  /** Id no provedor (a escolha no editor refaz a busca por ele no servidor). */
  id: string
  /** Imagem de prévia, só para a tela de escolha (pode expirar). */
  preview: string
  width: number
  height: number
  creditName: string
}

export interface PhotoHit extends HitBase {
  /** Mídia final já montada a partir da busca (Pexels e Unsplash). */
  ready?: StockImage | undefined
  /** Uso interno do servidor: endereço de aviso de download do Unsplash. */
  track?: string | undefined
}

export interface VideoHit extends HitBase {
  /** Vídeo pequeno para a prévia ao passar o mouse. */
  previewVideo?: string | undefined
  ready?: StockVideo | undefined
}

export interface PickContext {
  /** Organização dona do site (pasta da cópia do Pixabay). */
  orgId: string
  signal?: AbortSignal | undefined
}

export interface SearchOptions {
  perPage?: number | undefined
  /** "pt-BR": cada banco traduz para o próprio parâmetro de idioma. */
  locale?: string | undefined
  signal?: AbortSignal | undefined
}

export interface StockSource {
  readonly provider: StockProvider
  readonly label: string
  /** Tem vídeos? (o Unsplash só tem fotos) */
  readonly hasVideos: boolean
  /** Buscas por descrição que cabem numa geração sem estourar o limite do plano gratuito. */
  readonly searchBudget: number
  searchPhotos(query: string, options?: SearchOptions): Promise<PhotoHit[]>
  searchVideos(query: string, options?: SearchOptions): Promise<VideoHit[]>
  /** `hit` só quando veio da busca do próprio servidor (nunca do navegador). */
  pickPhoto(id: string, ctx: PickContext, hit?: PhotoHit): Promise<StockImage>
  pickVideo(id: string, ctx: PickContext, hit?: VideoHit): Promise<StockVideo>
  /** Verificação da chave (diagnóstico). */
  check(signal?: AbortSignal): Promise<void>
}

/** Grava a cópia no bucket `stock-media`; arquivo já existente conta como sucesso. */
export type StockStore = (path: string, body: Uint8Array, contentType: string, signal?: AbortSignal) => Promise<void>

export interface HttpOptions {
  label: string
  timeoutMs: number
  fetchImpl: typeof fetch
  headers?: Record<string, string> | undefined
  signal?: AbortSignal | undefined
}

const anySignal = (timeoutMs: number, signal?: AbortSignal) => AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])

/** GET de JSON com erros traduzidos (sem nunca incluir a URL, que pode ter a chave). */
export async function getJson(url: string, o: HttpOptions): Promise<unknown> {
  let res: Response
  try {
    res = await o.fetchImpl(url, { headers: { Accept: "application/json", ...o.headers }, signal: anySignal(o.timeoutMs, o.signal) })
  } catch (err) {
    throw new MediaError("unavailable", `Falha de conexão com o ${o.label}.`, { cause: err })
  }
  if (res.status === 401 || res.status === 403) throw new MediaError("auth", `Chave do ${o.label} inválida.`)
  if (res.status === 429) throw new MediaError("rate_limited", `Limite de requisições do ${o.label} atingido.`)
  if (res.status === 404) throw new MediaError("not_found", `Mídia não encontrada no ${o.label}.`)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    // O Pixabay responde 400 "[ERROR 400] Invalid or missing API key".
    if (res.status === 400 && /api key/i.test(text)) throw new MediaError("auth", `Chave do ${o.label} inválida.`)
    throw new MediaError("unavailable", `${o.label} respondeu ${String(res.status)}.`)
  }
  try {
    return (await res.json()) as unknown
  } catch (err) {
    throw new MediaError("invalid_response", `Resposta do ${o.label} em formato inesperado.`, { cause: err })
  }
}

/** Baixa um arquivo com limite de tamanho e tipo conferido. */
export async function download(
  url: string,
  o: HttpOptions & { maxBytes: number; types: readonly string[] },
): Promise<{ body: Uint8Array; contentType: string }> {
  let res: Response
  try {
    res = await o.fetchImpl(url, { signal: anySignal(o.timeoutMs, o.signal) })
  } catch (err) {
    throw new MediaError("unavailable", `Falha ao baixar do ${o.label}.`, { cause: err })
  }
  if (!res.ok) throw new MediaError("unavailable", `${o.label} respondeu ${String(res.status)} ao baixar.`)
  const contentType = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? ""
  if (!o.types.includes(contentType)) throw new MediaError("invalid_response", `Arquivo do ${o.label} de tipo inesperado.`)
  const declared = Number(res.headers.get("content-length") ?? "0")
  if (declared > o.maxBytes) throw new MediaError("invalid_response", `Arquivo do ${o.label} grande demais.`)
  const body = new Uint8Array(await res.arrayBuffer())
  if (body.byteLength === 0 || body.byteLength > o.maxBytes) throw new MediaError("invalid_response", `Arquivo do ${o.label} vazio ou grande demais.`)
  return { body, contentType }
}

export const clip = (s: string, max: number) => s.slice(0, max)
