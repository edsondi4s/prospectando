import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("./supabase/admin", () => ({ createAdminClient: () => null }))

const { checkDomainDns } = await import("./domain-check")

const lookup = (txt: string[][], cname: string[] = [], a: Record<string, string[]> = {}) => ({
  txt: async () => txt,
  cname: async () => cname,
  a: async (n: string) => a[n] ?? [],
})

describe("checkDomainDns", () => {
  it("exige o TXT com o token", async () => {
    const r = await checkDomainDns("x.com.br", "tok", { cname: "cname.vercel-dns.com" }, lookup([["outro"]]))
    expect(r.ok).toBe(false)
  })
  it("aceita TXT + CNAME para o destino", async () => {
    const r = await checkDomainDns("x.com.br", "tok", { cname: "cname.vercel-dns.com" }, lookup([["leadstudio-verify=tok"]], ["cname.vercel-dns.com."]))
    expect(r).toEqual({ ok: true })
  })
  it("recusa TXT certo sem apontamento", async () => {
    const r = await checkDomainDns("x.com.br", "tok", { cname: "cname.vercel-dns.com", ips: ["76.76.21.21"] }, lookup([["leadstudio-verify=tok"]], [], { "x.com.br": ["1.2.3.4"] }))
    expect(r.ok).toBe(false)
  })
  it("aceita registro A com IP aceito", async () => {
    const r = await checkDomainDns("x.com.br", "tok", { ips: ["76.76.21.21"] }, lookup([["leadstudio-verify=tok"]], [], { "x.com.br": ["76.76.21.21"] }))
    expect(r).toEqual({ ok: true })
  })
})
