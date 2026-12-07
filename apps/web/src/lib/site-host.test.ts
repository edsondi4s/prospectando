import { describe, expect, it } from "vitest"
import { classifyHost, normalizeHost, parseSiteKey, publicSiteUrl, readHostConfig, siteKey } from "./site-host"

const prod = { appHost: "app.leadstudio.com.br", sitesRoot: "meusites.com.br" }

describe("roteamento por host", () => {
  it("normaliza o host", () => {
    expect(normalizeHost("WWW.Padaria.com.br.:443")).toBe("www.padaria.com.br")
    expect(normalizeHost("bad host")).toBeNull()
    expect(normalizeHost("")).toBeNull()
  })

  it("mantém o painel no host do app, em IPs e localhost", () => {
    expect(classifyHost("app.leadstudio.com.br", prod)).toEqual({ kind: "app" })
    expect(classifyHost("10.0.0.5:3000", prod)).toEqual({ kind: "app" })
    expect(classifyHost("localhost:3000", prod)).toEqual({ kind: "app" })
    expect(classifyHost(null, prod)).toEqual({ kind: "app" })
  })

  it("reconhece o subdomínio do site", () => {
    expect(classifyHost("padaria-centro.meusites.com.br", prod)).toEqual({ kind: "slug", slug: "padaria-centro" })
    expect(classifyHost("a.b.meusites.com.br", prod)).toEqual({ kind: "unknown" })
    expect(classifyHost("meusites.com.br", prod)).toEqual({ kind: "unknown" })
  })

  it("trata os demais hosts como domínio personalizado (endereços da Vercel são o painel)", () => {
    expect(classifyHost("www.padaria.com.br", prod)).toEqual({ kind: "domain", host: "www.padaria.com.br" })
    expect(classifyHost("www.padaria.com.br", { appHost: "app.x.com", sitesRoot: null })).toEqual({ kind: "domain", host: "www.padaria.com.br" })
    expect(classifyHost("www.padaria.com.br", { appHost: null, sitesRoot: null })).toEqual({ kind: "app" })
    expect(classifyHost("prospectando-web-git-main-x.vercel.app", { appHost: "prospectando-web.vercel.app", sitesRoot: "meusites.com.br" })).toEqual({ kind: "app" })
  })

  it("usa localhost para os sites em desenvolvimento", () => {
    const dev = readHostConfig({ NEXT_PUBLIC_APP_URL: "http://localhost:3000", NODE_ENV: "development" })
    expect(dev).toEqual({ appHost: "localhost", sitesRoot: "localhost" })
    expect(classifyHost("padaria.localhost:3000", dev)).toEqual({ kind: "slug", slug: "padaria" })
    expect(readHostConfig({ NEXT_PUBLIC_APP_URL: "https://app.x.com", NODE_ENV: "production" }).sitesRoot).toBeNull()
  })

  it("monta e lê a chave interna", () => {
    expect(parseSiteKey(siteKey({ kind: "slug", slug: "padaria" }))).toEqual({ slug: "padaria" })
    expect(parseSiteKey(siteKey({ kind: "domain", host: "www.padaria.com.br" }))).toEqual({ host: "www.padaria.com.br" })
    expect(parseSiteKey("s~-x")).toBeNull()
    expect(parseSiteKey("x~y")).toBeNull()
  })

  it("monta o endereço público", () => {
    const env = { NEXT_PUBLIC_APP_URL: "http://localhost:3000", NODE_ENV: "development" }
    expect(publicSiteUrl({ slug: "padaria" }, env)).toBe("http://padaria.localhost:3000")
    expect(publicSiteUrl({ slug: "padaria", primaryHost: "www.padaria.com.br" }, env)).toBe("https://www.padaria.com.br")
    expect(publicSiteUrl({ slug: "padaria" }, { NEXT_PUBLIC_APP_URL: "https://app.x.com", SITES_ROOT_DOMAIN: "sites.x.com", NODE_ENV: "production" })).toBe(
      "https://padaria.sites.x.com",
    )
  })
})
