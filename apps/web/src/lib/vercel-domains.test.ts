import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("./logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const { addVercelDomain, removeVercelDomain, vercelDomainStatus } = await import("./vercel-domains")

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

describe("vercel-domains", () => {
  const fetchMock = vi.fn<typeof fetch>()
  beforeEach(() => {
    vi.stubEnv("VERCEL_API_TOKEN", "tok_abcdefghijklmnop")
    vi.stubEnv("VERCEL_PROJECT_ID", "prj_123")
    vi.stubEnv("VERCEL_TEAM_ID", "team_1")
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubGlobal("fetch", fetchMock)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it("fica desligado sem token", async () => {
    vi.stubEnv("VERCEL_API_TOKEN", "")
    expect(await addVercelDomain("a.com.br")).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("cadastra no projeto, com a branch do Preview e o time", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { name: "a.com.br" }))
    expect(await addVercelDomain("a.com.br")).toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe("https://api.vercel.com/v10/projects/prj_123/domains?teamId=team_1")
    expect(JSON.parse(String(init?.body))).toEqual({ name: "a.com.br", gitBranch: "develop" })
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok_abcdefghijklmnop")
  })

  it("aceita domínio já cadastrado neste projeto", async () => {
    fetchMock.mockResolvedValueOnce(json(409, { error: { code: "domain_already_exists" } })).mockResolvedValueOnce(json(200, { name: "a.com.br" }))
    expect(await addVercelDomain("a.com.br")).toEqual({ ok: true })
  })

  it("explica domínio usado em outro projeto", async () => {
    fetchMock.mockResolvedValueOnce(json(409, { error: { code: "domain_already_in_use" } })).mockResolvedValueOnce(json(404, {}))
    const r = await addVercelDomain("a.com.br")
    expect(r?.ok).toBe(false)
  })

  it("remover ignora 404", async () => {
    fetchMock.mockResolvedValueOnce(json(404, {}))
    expect(await removeVercelDomain("a.com.br")).toEqual({ ok: true })
  })

  it("status: DNS mal configurado mostra o CNAME recomendado", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { verified: true }))
      .mockResolvedValueOnce(json(200, { misconfigured: true, recommendedCNAME: [{ rank: 1, value: "abc.vercel-dns-017.com." }] }))
    const r = await vercelDomainStatus("a.com.br")
    expect(r).toEqual({ ok: false, error: expect.stringContaining("CNAME abc.vercel-dns-017.com") })
  })

  it("status: pede o TXT da Vercel quando a posse não foi confirmada", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { verified: false, verification: [{ type: "TXT", domain: "_vercel.a.com.br", value: "vc-domain-verify=x" }] }))
      .mockResolvedValueOnce(json(400, {}))
    const r = await vercelDomainStatus("a.com.br")
    expect(r).toEqual({ ok: false, error: expect.stringContaining("_vercel.a.com.br") })
  })

  it("status: tudo certo", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { verified: true })).mockResolvedValueOnce(json(200, { misconfigured: false }))
    expect(await vercelDomainStatus("a.com.br")).toEqual({ ok: true })
  })
})
