import http from "node:http"
import type { AddressInfo } from "node:net"
import zlib from "node:zlib"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { robotsAllows } from "./robots"
import { checkPublicUrl, FetchRefusal, isPublicAddress, safeGet } from "./safe-fetch"

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::a00:1",
  ])("recusa %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false)
  })
  it.each(["8.8.8.8", "200.147.67.142", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("aceita %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true)
  })
  it("não é IP: recusa", () => {
    expect(isPublicAddress("exemplo.com")).toBe(false)
  })
})

describe("checkPublicUrl", () => {
  it.each([
    ["ftp://exemplo.com/", "invalid_url"],
    ["https://user:senha@exemplo.com/", "invalid_url"],
    ["https://exemplo.com:8443/", "invalid_url"],
    ["http://localhost/", "blocked_address"],
    ["http://intranet/", "blocked_address"],
    ["http://servidor.local/", "blocked_address"],
    ["http://169.254.169.254/latest/meta-data", "blocked_address"],
    ["http://[::1]/", "blocked_address"],
    ["http://2130706433/", "blocked_address"],
    ["isto não é url", "invalid_url"],
  ])("recusa %s", (url, code) => {
    expect(() => checkPublicUrl(url)).toThrow(expect.objectContaining({ code }) as Error)
  })
  it("aceita site público e remove o fragmento", () => {
    expect(checkPublicUrl("https://www.exemplo.com.br/pagina#topo").href).toBe("https://www.exemplo.com.br/pagina")
  })
})

describe("safeGet", () => {
  let server: http.Server
  let port = 0
  const routes: Record<string, (res: http.ServerResponse) => void> = {
    "/ok": (res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      res.end("<h1>Olá</h1>")
    },
    "/gzip": (res) => {
      res.writeHead(200, { "content-type": "text/css", "content-encoding": "gzip" })
      res.end(zlib.gzipSync("body{color:red}"))
    },
    "/grande": (res) => {
      res.writeHead(200, { "content-type": "text/html" })
      res.end("x".repeat(50_000))
    },
    "/bomba": (res) => {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" })
      res.end(zlib.gzipSync("a".repeat(5_000_000)))
    },
    "/metadados": (res) => {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" })
      res.end()
    },
    "/interno": (res) => {
      res.writeHead(301, { location: "http://interno.exemplo.com/ok" })
      res.end()
    },
    "/imagem": (res) => {
      res.writeHead(200, { "content-type": "image/png" })
      res.end("png")
    },
    "/lento": (res) => {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/html" })
        res.end("tarde")
      }, 2000)
    },
  }

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const route = routes[req.url ?? ""]
      if (route) route(res)
      else {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })

  // "site.exemplo.com" resolve para 127.0.0.1 só aqui (liberado por `allowAddress`);
  // "interno.exemplo.com" resolve para um IP privado e nunca é liberado.
  const opts = (extra: Partial<Parameters<typeof safeGet>[1]> = {}) => ({
    accept: ["text/html", "text/css"],
    maxBytes: 10_000,
    timeoutMs: 1000,
    resolver: (host: string) =>
      Promise.resolve(host === "site.exemplo.com" ? [{ address: "127.0.0.1", family: 4 }] : host === "interno.exemplo.com" ? [{ address: "10.0.0.5", family: 4 }] : []),
    allowAddress: (a: string) => a === "127.0.0.1",
    ...extra,
  })

  // URLs públicas não têm porta: nos testes, a porta 80 é trocada pela do servidor local.
  const at = (path: string) => `http://site.exemplo.com${path}`

  beforeAll(() => {
    const original = http.request.bind(http)
    ;(http as { request: typeof http.request }).request = ((url: URL, options: http.RequestOptions, cb?: (res: http.IncomingMessage) => void) =>
      original(url, { ...options, port }, cb)) as typeof http.request
  })

  it("lê HTML e CSS comprimido", async () => {
    expect((await safeGet(at("/ok"), opts())).body).toBe("<h1>Olá</h1>")
    expect((await safeGet(at("/gzip"), opts())).body).toBe("body{color:red}")
  })

  it("devolve o status quando não é 200", async () => {
    expect((await safeGet(at("/nada"), opts())).status).toBe(404)
  })

  it("recusa resposta grande demais, inclusive comprimida (bomba de compressão)", async () => {
    await expect(safeGet(at("/grande"), opts())).rejects.toMatchObject({ code: "too_large" })
    await expect(safeGet(at("/bomba"), opts())).rejects.toMatchObject({ code: "too_large" })
  })

  it("recusa redirecionamento para metadados da nuvem ou para host que resolve em IP interno", async () => {
    await expect(safeGet(at("/metadados"), opts())).rejects.toMatchObject({ code: "blocked_address" })
    await expect(safeGet(at("/interno"), opts())).rejects.toMatchObject({ code: "blocked_address" })
  })

  it("recusa host que resolve para IP interno (sem liberação)", async () => {
    await expect(safeGet(at("/ok"), opts({ allowAddress: undefined }))).rejects.toMatchObject({ code: "blocked_address" })
  })

  it("recusa tipo inesperado e resposta lenta", async () => {
    await expect(safeGet(at("/imagem"), opts())).rejects.toBeInstanceOf(FetchRefusal)
    await expect(safeGet(at("/lento"), opts({ timeoutMs: 300 }))).rejects.toMatchObject({ code: "timeout" })
  })
})

describe("robots.txt", () => {
  const txt = `
User-agent: *
Disallow: /admin
Allow: /admin/publico
Disallow: /*.pdf$

User-agent: GPTBot
Disallow: /
`
  it("aplica o grupo * com a regra mais longa", () => {
    expect(robotsAllows(txt, "/")).toBe(true)
    expect(robotsAllows(txt, "/admin/x")).toBe(false)
    expect(robotsAllows(txt, "/admin/publico/a")).toBe(true)
    expect(robotsAllows(txt, "/arquivo.pdf")).toBe(false)
    expect(robotsAllows(txt, "/arquivo.pdf?x=1")).toBe(true)
  })
  it("respeita um grupo específico para o nosso robô", () => {
    expect(robotsAllows("User-agent: LeadStudioBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/")).toBe(false)
    expect(robotsAllows("User-agent: *\nDisallow: /", "/pagina")).toBe(false)
    expect(robotsAllows("", "/")).toBe(true)
  })
})
