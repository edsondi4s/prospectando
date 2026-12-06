import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test.describe("landing", () => {
  test("renderiza, é indexável e possui SEO básico", async ({ page }) => {
    const response = await page.goto("/")
    expect(response?.status()).toBe(200)
    expect(response?.headers()["x-robots-tag"]).toBeUndefined()
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontre clientes")
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^http:\/\/localhost:\d+\/?$/)
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /LeadStudio/)
    const jsonLd = await page.locator('script[type="application/ld+json"]').textContent()
    expect(JSON.parse(jsonLd ?? "{}")["@type"]).toBe("SoftwareApplication")
  })

  test("sem violações de acessibilidade (WCAG A/AA)", async ({ page }) => {
    await page.goto("/")
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
})

test.describe("cabeçalhos de segurança", () => {
  test("CSP com nonce, anti-framing e HSTS", async ({ request }) => {
    const response = await request.get("/login")
    const h = response.headers()
    expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/)
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'")
    expect(h["x-frame-options"]).toBe("DENY")
    expect(h["x-content-type-options"]).toBe("nosniff")
    expect(h["strict-transport-security"]).toContain("max-age=")
    expect(h["x-robots-tag"]).toBe("noindex, nofollow")
    expect(h["x-powered-by"]).toBeUndefined()
  })

  test("nonce muda a cada requisição", async ({ request }) => {
    const a = (await request.get("/login")).headers()["content-security-policy"]
    const b = (await request.get("/login")).headers()["content-security-policy"]
    expect(a).not.toBe(b)
  })

  test("robots.txt bloqueia o painel", async ({ request }) => {
    const body = await (await request.get("/robots.txt")).text()
    expect(body).toContain("Disallow: /")
    expect(body).toContain("Allow: /$")
  })
})

test.describe("proteção de rotas", () => {
  for (const path of ["/o/qualquer", "/account/security", "/onboarding", "/mfa", "/reset-password"]) {
    test(`${path} exige login`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
    })
  }

  test("logout via GET não é aceito", async ({ request }) => {
    const response = await request.get("/auth/signout")
    expect(response.status()).toBe(405)
  })

  test("logout com origem externa é recusado", async ({ request }) => {
    const response = await request.post("/auth/signout", { headers: { origin: "https://evil.example" }, maxRedirects: 0 })
    expect(response.status()).toBe(403)
  })

  test("callback com código inválido não abre sessão nem redireciona para fora", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=x&type=recovery&next=//evil.example")
    await expect(page).toHaveURL(/\/login\?error=link_invalid/)
    await expect(page.getByRole("status")).toContainText("inválido")
  })
})

test.describe("formulários de autenticação", () => {
  test("login valida campos no cliente", async ({ page }) => {
    await page.goto("/login")
    await page.getByRole("button", { name: "Entrar" }).click()
    await expect(page.getByText("Informe um e-mail válido.")).toBeVisible()
    await expect(page.getByText("Informe sua senha.")).toBeVisible()
    await expect(page.getByLabel("E-mail")).toHaveAttribute("aria-invalid", "true")
  })

  test("cadastro aplica a política de senha e exige termos", async ({ page }) => {
    await page.goto("/signup")
    await page.getByLabel("Nome completo").fill("Ana Souza")
    await page.getByLabel("E-mail de trabalho").fill("ana@example.com")
    await page.getByLabel("Senha", { exact: true }).fill("fraca")
    await page.getByRole("button", { name: "Criar conta" }).click()
    await expect(page.getByText("Use ao menos 12 caracteres.")).toBeVisible()
    await expect(page.getByText("É necessário aceitar os termos.")).toBeVisible()
  })

  for (const path of ["/login", "/signup", "/forgot-password"]) {
    test(`${path} sem violações de acessibilidade`, async ({ page }) => {
      await page.goto(path)
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([])
    })
  }

  test("tema claro também atende contraste", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" })
    await page.addInitScript(() => localStorage.setItem("theme", "light"))
    await page.goto("/login")
    await expect(page.locator("html")).toHaveClass(/light/)
    const results = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])
  })
})
