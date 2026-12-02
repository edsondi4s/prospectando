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
  it("não libera hosts de terceiros para imagens ou conexões", () => {
    const csp = buildAdminCsp({ nonce: "n", dev: false })
    expect(csp).toContain("img-src 'self' data: blob:;")
    expect(csp).not.toContain("openstreetmap")
  })
  it("gera nonces distintos", () => {
    expect(generateNonce()).not.toBe(generateNonce())
  })
})
