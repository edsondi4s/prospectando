import { describe, expect, it } from "vitest"
import { buildAdminCsp, buildSiteCsp, generateNonce } from "./csp"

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
    expect(csp).toContain("img-src 'self' data: blob: https://images.pexels.com https://images.unsplash.com https://pixabay.com https://cdn.pixabay.com;")
    expect(csp).toContain("media-src 'self' https://videos.pexels.com https://cdn.pixabay.com;")
    // Cópias do Pixabay (vídeo) vêm do Storage do Supabase.
    expect(buildAdminCsp({ nonce: "n", supabaseUrl: "https://x.supabase.co", dev: false })).toContain("media-src 'self' https://videos.pexels.com https://cdn.pixabay.com https://x.supabase.co;")
    expect(csp).toContain("connect-src 'self';")
    expect(csp).not.toContain("openstreetmap")
  })
  it("gera nonces distintos", () => {
    expect(generateNonce()).not.toBe(generateNonce())
  })
})

describe("buildSiteCsp", () => {
  it("só executa scripts com nonce e não herda conexões do painel", () => {
    const csp = buildSiteCsp({ nonce: "n1", dev: false })
    expect(csp).toContain("script-src 'self' 'nonce-n1' 'strict-dynamic'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).not.toContain("unsafe-eval")
    expect(csp).not.toContain("supabase")
  })
})
