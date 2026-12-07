import { describe, expect, it } from "vitest"
import { resolveAppUrl } from "./app-url"
import { publicSiteUrl, readHostConfig } from "./site-host"

describe("resolveAppUrl", () => {
  it("usa NEXT_PUBLIC_APP_URL quando é um endereço real", () => {
    expect(resolveAppUrl({ NEXT_PUBLIC_APP_URL: "https://app.exemplo.com/", VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" })).toBe("https://app.exemplo.com")
  })
  it("na Vercel, troca localhost pelo domínio de produção", () => {
    expect(resolveAppUrl({ NEXT_PUBLIC_APP_URL: "http://localhost:3000", VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "prospectando-web.vercel.app" })).toBe("https://prospectando-web.vercel.app")
    expect(resolveAppUrl({ VERCEL: "1", VERCEL_URL: "prev-abc.vercel.app" })).toBe("https://prev-abc.vercel.app")
  })
  it("fora da Vercel não inventa nada", () => {
    expect(resolveAppUrl({ NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe("http://localhost:3000")
    expect(resolveAppUrl({})).toBeUndefined()
  })
  it("o host do painel e os subdomínios seguem o endereço resolvido", () => {
    const env = { NEXT_PUBLIC_APP_URL: "http://localhost:3000", VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "prospectando-web.vercel.app", NODE_ENV: "production", SITES_ROOT_DOMAIN: "meusites.com.br" }
    expect(readHostConfig(env).appHost).toBe("prospectando-web.vercel.app")
    expect(publicSiteUrl({ slug: "padaria-sol" }, env)).toBe("https://padaria-sol.meusites.com.br")
  })
})
