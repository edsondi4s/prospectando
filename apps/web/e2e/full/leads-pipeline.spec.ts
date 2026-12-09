import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { signUpAndConfirm } from "./helpers"

/**
 * Etapa 3 contra Supabase real: lead manual → nota/tag → mudança de estágio →
 * kanban → dashboard → prospecção sem chave ("não configurado").
 */
test.describe.configure({ mode: "serial" })

const run = `${Date.now().toString(36)}l`
const owner = { name: "Lia Gestora", email: `lia-${run}@e2e.test` }
const slug = `leads-${run}`

test("cria organização e um lead manual", async ({ page }) => {
  await signUpAndConfirm(page, owner.name, owner.email)
  await expect(page).toHaveURL(/\/onboarding/)
  await page.getByLabel("Nome da organização").fill(`Leads ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))

  await page.goto(`/o/${slug}/leads?view=list`)
  await expect(page.getByText("Nenhum lead ainda")).toBeVisible()
  await page.getByRole("button", { name: "Novo lead" }).click()
  const dialog = page.getByRole("dialog", { name: "Novo lead" })
  await dialog.getByLabel("Nome da empresa").fill("Padaria São João")
  await dialog.getByLabel("Nicho").fill("Padaria")
  await dialog.getByLabel("Telefone").fill("(11) 99999-0001")
  await dialog.getByLabel("Website").fill("javascript:alert(1)")
  await dialog.getByRole("button", { name: "Criar lead" }).click()
  await expect(dialog.getByText("Informe uma URL válida (http/https).")).toBeVisible()
  await dialog.getByLabel("Website").fill("")
  await dialog.getByRole("button", { name: "Criar lead" }).click()

  await expect(page).toHaveURL(new RegExp(`/o/${slug}/leads/[0-9a-f-]{36}$`))
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Padaria São João")
  // Score v2: sem website (50) + telefone (25) = 75
  await expect(page.getByTitle("Oportunidade alta").first()).toContainText("75")
  await expect(page.getByText("criou o lead (Manual)")).toBeVisible()
})

test("nota, tag e mudança de estágio entram no histórico", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel("E-mail").fill(owner.email)
  await page.getByLabel("Senha", { exact: true }).fill("SenhaForte2026!x")
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page).not.toHaveURL(/\/login/)

  await page.goto(`/o/${slug}/leads?q=sao joao`)
  await page.getByRole("link", { name: "Padaria São João" }).click()

  await page.getByLabel("Nova nota").fill("Cliente prefere contato à tarde.")
  await page.getByRole("button", { name: "Adicionar nota" }).click()
  await expect(page.getByText("Cliente prefere contato à tarde.")).toBeVisible()

  await page.getByLabel("Nova tag").fill("Quente")
  await page.getByRole("button", { name: "Adicionar tag" }).click()
  await expect(page.getByRole("button", { name: "Remover tag Quente" })).toBeVisible()

  await page.getByLabel("Estágio no pipeline").selectOption({ label: "Qualificado" })
  await expect(page.getByText(/moveu de “Novo lead” para “Qualificado”/)).toBeVisible()

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
  expect(axe.violations).toEqual([])
})

test("kanban mostra o cartão no estágio e permite mover pelo menu", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel("E-mail").fill(owner.email)
  await page.getByLabel("Senha", { exact: true }).fill("SenhaForte2026!x")
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page).not.toHaveURL(/\/login/)

  await page.goto(`/o/${slug}/pipeline`)
  const qualified = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: /Qualificado/ }) })
  await expect(qualified.getByRole("link", { name: "Padaria São João" })).toBeVisible()

  await page.getByRole("button", { name: "Mover Padaria São João para…" }).click()
  await page.getByRole("menuitemradio", { name: "Em negociação" }).click()
  const negotiation = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: /Em negociação/ }) })
  await expect(negotiation.getByRole("link", { name: "Padaria São João" })).toBeVisible()
  await page.reload()
  await expect(negotiation.getByRole("link", { name: "Padaria São João" })).toBeVisible()

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
  expect(axe.violations).toEqual([])
})

test("dashboard reflete os dados e prospecção sem chave mostra estado não configurado", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel("E-mail").fill(owner.email)
  await page.getByLabel("Senha", { exact: true }).fill("SenhaForte2026!x")
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page).not.toHaveURL(/\/login/)

  await page.goto(`/o/${slug}`)
  await expect(page.getByText("Leads ativos").first()).toBeVisible()
  await expect(page.getByRole("list", { name: "Leads por estágio" })).toContainText("Em negociação")
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
  expect(axe.violations).toEqual([])

  await page.goto(`/o/${slug}/prospecting`)
  // Prospecção sem chave: formulário disponível (a busca externa não é executada no CI).
  await expect(page.getByLabel("Nicho ou palavra-chave")).toBeVisible()
  await expect(page.getByRole("button", { name: "Buscar empresas" })).toBeVisible()
  // Globo da prospecção em repouso, com o convite para a primeira busca.
  await expect(page.getByRole("heading", { name: "Encontre empresas para prospectar" })).toBeVisible()
  await expect(page.getByText(/O globo vai até a região/)).toBeVisible()
  const prospectingAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
  expect(prospectingAxe.violations).toEqual([])
  // Sem mapa por enquanto: só nicho, região e quantidade de leads.
  await expect(page.getByRole("application", { name: /Mapa/ })).toHaveCount(0)
  await expect(page.getByLabel("Quantidade de leads")).toHaveValue("20")
  await page.getByLabel("Quantidade de leads").selectOption("10")

  // Sugestão de nichos: o chip preenche o termo e o nicho é reconhecido.
  await page.getByRole("button", { name: "Padaria", exact: true }).click()
  await expect(page.getByLabel("Nicho ou palavra-chave")).toHaveValue("Padaria")
  await expect(page.getByText(/Nicho reconhecido: Padaria/)).toBeVisible()

  // Autocomplete da região: estados funcionam mesmo sem acesso ao IBGE.
  const region = page.getByRole("combobox", { name: "Região" })
  await region.fill("Minas")
  const option = page.getByRole("option", { name: /Minas Gerais/ })
  // A primeira consulta baixa a lista de municípios do IBGE (com fallback só de estados).
  await expect(option).toBeVisible({ timeout: 25_000 })
  await region.press("ArrowDown")
  await region.press("Enter")
  await expect(region).toHaveValue("Minas Gerais (estado)")
  await expect(page.getByText("Estado inteiro: use um nicho da lista.")).toBeVisible()

  // CEP incompleto pede os 8 dígitos sem consultar serviços externos.
  await region.fill("01310")
  await expect(page.getByText("Digite os 8 dígitos do CEP.")).toBeVisible()
})
