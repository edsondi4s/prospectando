import { describe, expect, it } from "vitest"
import { buildAdminCsp, generateNonce } from "./csp"

describe("buildAdminCsp", () => {
  it("inclui nonce, Supabase e bloqueia framing", () => {
    const csp = buildAdminCsp({ nonce: "abc", supabaseUrl: "https://x.supabase.co", dev: false })
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'")
    expect(csp).toContain("wss://x.supabase.co")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain("unsafe-eval")
    expect(csp).toContain("upgrade-insecure-requests")
  })
  it("libera tiles do OpenStreetMap somente quando solicitado, apenas como imagem", () => {
    const without = buildAdminCsp({ nonce: "n", dev: false })
    expect(without).not.toContain("openstreetmap")
    const withTiles = buildAdminCsp({ nonce: "n", dev: false, osmTiles: true })
    expect(withTiles).toContain("img-src 'self' data: blob: https://tile.openstreetmap.org")
    expect(withTiles).toContain("connect-src 'self';")
    expect(withTiles).not.toMatch(/script-src[^;]*openstreetmap/)
    expect(withTiles).not.toContain("googleapis")
  })
  it("gera nonces distintos", () => {
    expect(generateNonce()).not.toBe(generateNonce())
  })
})
