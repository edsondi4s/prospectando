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
  it("libera Google Maps somente quando solicitado", () => {
    const without = buildAdminCsp({ nonce: "n", dev: false })
    expect(without).not.toContain("googleapis")
    const withMaps = buildAdminCsp({ nonce: "n", dev: false, googleMaps: true })
    expect(withMaps).toContain("connect-src 'self' https://maps.googleapis.com")
    expect(withMaps).toContain("https://maps.gstatic.com")
    expect(withMaps).toContain("font-src 'self' https://fonts.gstatic.com")
  })
  it("gera nonces distintos", () => {
    expect(generateNonce()).not.toBe(generateNonce())
  })
})
