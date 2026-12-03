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
  it("só o banco de imagens licenciado é liberado para mídia; conexões continuam fechadas", () => {
    const csp = buildAdminCsp({ nonce: "n", dev: false })
    expect(csp).toContain("img-src 'self' data: blob: https://images.pexels.com;")
    expect(csp).toContain("media-src 'self' https://videos.pexels.com;")
    expect(csp).toContain("connect-src 'self';")
    expect(csp).not.toContain("openstreetmap")
  })
  it("gera nonces distintos", () => {
    expect(generateNonce()).not.toBe(generateNonce())
  })
})
