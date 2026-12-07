import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import http from "node:http"
import https from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"
import zlib from "node:zlib"

/**
 * Leitura de páginas públicas indicadas pelo usuário (referência visual), com
 * proteção contra SSRF: só http/https nas portas padrão, sem usuário/senha na
 * URL, e a conexão é feita no IP já conferido (a checagem está no `lookup`
 * do próprio socket, então não há troca de DNS entre conferir e conectar).
 * Endereços privados, de loopback, link-local (metadados de nuvem), CGNAT,
 * multicast e reservados são recusados, inclusive após redirecionamentos.
 * Tamanho e tempo são limitados; o conteúdo é só lido como texto, nunca
 * executado.
 */

export type FetchRefusalCode = "invalid_url" | "blocked_address" | "too_large" | "timeout" | "http_error" | "wrong_type" | "network" | "too_many_redirects"

export class FetchRefusal extends Error {
  constructor(
    readonly code: FetchRefusalCode,
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = "FetchRefusal"
  }
}

const BLOCKED = new BlockList()
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv4")
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv6")
}

/** O endereço é público (pode ser acessado pelo servidor)? */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !BLOCKED.check(address, "ipv4")
  if (family !== 6) return false
  const lower = address.toLowerCase()
  // IPv4 mapeado em IPv6 (::ffff:10.0.0.1 ou ::ffff:a00:1): confere o IPv4.
  const mapped = /^(?:0{0,4}:){0,5}:?ffff:(.+)$/.exec(lower)?.[1]
  if (mapped) {
    if (isIP(mapped) === 4) return isPublicAddress(mapped)
    const parts = mapped.split(":")
    if (parts.length === 2) {
      const n = parts.map((p) => parseInt(p, 16))
      if (n.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff)) {
        const [hi = 0, lo = 0] = n
        return isPublicAddress(`${String(hi >> 8)}.${String(hi & 255)}.${String(lo >> 8)}.${String(lo & 255)}`)
      }
    }
    return false
  }
  return !BLOCKED.check(lower, "ipv6")
}

type Resolver = (hostname: string) => Promise<LookupAddress[]>

const systemResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => (err ? reject(err) : resolve(addresses)))
  })

/** `lookup` do socket: resolve, recusa se algum endereço não for público e conecta no conferido. */
function guardedLookup(resolver: Resolver): LookupFunction {
  return (hostname, options, callback) => {
    resolver(hostname).then(
      (addresses) => {
        const usable = addresses.filter((a) => (options.family === 4 || options.family === 6 ? a.family === options.family : true))
        if (usable.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
          const err = Object.assign(new Error("Endereço não público"), { code: "EBLOCKED" })
          callback(err, "", 4)
          return
        }
        if (options.all) (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, usable)
        else callback(null, usable[0]?.address ?? "", usable[0]?.family ?? 4)
      },
      (err: NodeJS.ErrnoException) => callback(err, "", 4),
    )
  }
}

/** Confere a URL antes de qualquer conexão. Lança FetchRefusal("invalid_url" | "blocked_address"). */
export function checkPublicUrl(raw: string | URL): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new FetchRefusal("invalid_url", "Endereço inválido.")
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchRefusal("invalid_url", "Use um endereço http:// ou https://.")
  if (url.username || url.password) throw new FetchRefusal("invalid_url", "O endereço não pode ter usuário ou senha.")
  if (url.port !== "") throw new FetchRefusal("invalid_url", "Use o endereço do site sem porta.")
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new FetchRefusal("blocked_address", "Este endereço não é de um site público.")
  } else if (!host.includes(".") || /\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|example)$/i.test(host) || host.toLowerCase() === "localhost") {
    throw new FetchRefusal("blocked_address", "Este endereço não é de um site público.")
  }
  url.hash = ""
  return url
}

export const USER_AGENT = "Mozilla/5.0 (compatible; LeadStudioBot/1.0; +referencia-visual)"

export interface SafeGetOptions {
  /** Tipos aceitos (prefixo do Content-Type). Vazio = qualquer texto. */
  accept: readonly string[]
  maxBytes: number
  timeoutMs: number
  maxRedirects?: number
  /** Testes: resolvedor de DNS no lugar do sistema. */
  resolver?: Resolver
  /** Testes: permite um endereço não público específico (nunca usado em produção). */
  allowAddress?: (address: string) => boolean
}

export interface SafeResponse {
  url: URL
  status: number
  contentType: string
  body: string
}

function charsetOf(contentType: string): string {
  const cs = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase()
  if (!cs) return "utf-8"
  try {
    new TextDecoder(cs)
    return cs
  } catch {
    return "utf-8"
  }
}

function requestOnce(url: URL, opts: SafeGetOptions, deadline: number): Promise<{ status: number; location?: string; contentType: string; body?: string }> {
  return new Promise((resolve, reject) => {
    const resolver = opts.resolver ?? systemResolver
    const allow = opts.allowAddress
    const client = url.protocol === "https:" ? https : http
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      reject(new FetchRefusal("timeout", "O site demorou demais para responder."))
      return
    }
    const req = client.request(
      url,
      {
        method: "GET",
        headers: {
          "user-agent": USER_AGENT,
          accept: opts.accept.length ? `${opts.accept.join(", ")};q=1, */*;q=0.1` : "text/*",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "pt-BR,pt;q=0.9,en;q=0.6",
        },
        lookup: allow ? testLookup(resolver, allow) : guardedLookup(resolver),
        agent: false,
        timeout: remaining,
      },
      (res) => {
        const status = res.statusCode ?? 0
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase()
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          resolve({ status, location: res.headers.location, contentType })
          return
        }
        if (status !== 200) {
          res.resume()
          resolve({ status, contentType })
          return
        }
        if (opts.accept.length > 0 && !opts.accept.some((t) => contentType.startsWith(t))) {
          res.resume()
          reject(new FetchRefusal("wrong_type", "O endereço não é uma página da web.", status))
          return
        }
        const declared = Number(res.headers["content-length"] ?? 0)
        if (declared > opts.maxBytes * 4) {
          res.destroy()
          reject(new FetchRefusal("too_large", "A página é grande demais para ser lida."))
          return
        }
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase()
        const stream =
          encoding === "gzip" || encoding === "x-gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? res.pipe(zlib.createInflate())
              : encoding === "br"
                ? res.pipe(zlib.createBrotliDecompress())
                : res
        const chunks: Buffer[] = []
        let size = 0
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length
          if (size > opts.maxBytes) {
            res.destroy()
            stream.destroy()
            reject(new FetchRefusal("too_large", "A página é grande demais para ser lida."))
            return
          }
          chunks.push(chunk)
        })
        stream.on("error", () => reject(new FetchRefusal("network", "Não foi possível ler a resposta do site.")))
        stream.on("end", () => {
          const body = new TextDecoder(charsetOf(contentType)).decode(Buffer.concat(chunks))
          resolve({ status, contentType, body })
        })
      },
    )
    req.on("timeout", () => {
      req.destroy()
      reject(new FetchRefusal("timeout", "O site demorou demais para responder."))
    })
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err instanceof FetchRefusal) reject(err)
      else if (err.code === "EBLOCKED") reject(new FetchRefusal("blocked_address", "Este endereço não é de um site público."))
      else reject(new FetchRefusal("network", "Não foi possível acessar o site."))
    })
    req.end()
  })
}

/** Só nos testes: aceita os endereços liberados explicitamente além dos públicos. */
function testLookup(resolver: Resolver, allow: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    resolver(hostname).then(
      (addresses) => {
        if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address) && !allow(a.address))) {
          callback(Object.assign(new Error("Endereço não público"), { code: "EBLOCKED" }), "", 4)
          return
        }
        if (options.all) (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses)
        else callback(null, addresses[0]?.address ?? "", addresses[0]?.family ?? 4)
      },
      (err: NodeJS.ErrnoException) => callback(err, "", 4),
    )
  }
}

/**
 * GET seguro. Segue até `maxRedirects` redirecionamentos (cada destino passa
 * pelas mesmas checagens). Respostas diferentes de 200 voltam com `status` e
 * corpo vazio, para quem chama decidir (ex.: robots.txt 404 = liberado).
 */
export async function safeGet(raw: string | URL, opts: SafeGetOptions): Promise<SafeResponse> {
  const deadline = Date.now() + opts.timeoutMs
  let url = checkPublicUrl(raw)
  for (let hop = 0; hop <= (opts.maxRedirects ?? 3); hop++) {
    const res = await requestOnce(url, opts, deadline)
    if (res.location !== undefined) {
      let next: URL
      try {
        next = new URL(res.location, url)
      } catch {
        throw new FetchRefusal("invalid_url", "O site redirecionou para um endereço inválido.")
      }
      url = checkPublicUrl(next)
      continue
    }
    return { url, status: res.status, contentType: res.contentType, body: res.body ?? "" }
  }
  throw new FetchRefusal("too_many_redirects", "O site redirecionou vezes demais.")
}
