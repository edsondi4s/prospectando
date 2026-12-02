import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { signUpAndConfirm } from "./helpers"

/**
 * Etapa 4 contra Supabase real, SEM worker de IA rodando: a geração com IA não
 * é oferecida (nada de dados simulados), a página de protótipos começa vazia e
 * o site por modelo pronto é criado de verdade, sem IA.
 */
test.describe.configure({ mode: "serial" })

const run = `${Date.now().toString(36)}g`
const slug = `gen-${run}`

test("sem worker, a IA não é oferecida e o site por modelo pronto é criado", async ({ page }) => {
  await signUpAndConfirm(page, "Gil Gerador", `gil-${run}@e2e.test`)
  await page.getByLabel("Nome da organização").fill(`Gen ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))

  await page.goto(`/o/${slug}/leads`)
  await page.getByRole("button", { name: "Novo lead" }).click()
  const dialog = page.getByRole("dialog", { name: "Novo lead" })
  await dialog.getByLabel("Nome da empresa").fill("Oficina Central")
  await dialog.getByRole("button", { name: "Criar lead" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/leads/[0-9a-f-]{36}$`))

  const leadUrl = page.url()
  const site = page.getByRole("complementary", { name: "Resumo do lead" })
  await expect(site.getByText("Nenhum site gerado para este lead ainda.")).toBeVisible()
  await expect(site.getByRole("button", { name: /com IA/ })).toHaveCount(0)
  await expect(site.getByText(/A geração com IA aparece quando o worker estiver configurado/)).toBeVisible()
  await expect(site.getByText(/Orçamento de IA do mês/)).toBeVisible()

  await page.getByRole("link", { name: "Protótipos" }).first().click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes$`))
  await expect(page.getByText("Nenhum protótipo ainda")).toBeVisible()
  await expect(page.getByText("Nenhuma geração solicitada.")).toBeVisible()

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()
  expect(results.violations).toEqual([])

  await page.goto(leadUrl)
  await page.getByRole("complementary", { name: "Resumo do lead" }).getByRole("button", { name: "Criar site com modelo pronto" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes/[0-9a-f-]{36}$`), { timeout: 20_000 })
  await expect(page.getByText(/Criada a partir de modelo pronto/)).toBeVisible()
  await expect(page.getByText("Seu carro em boas mãos").or(page.getByText("Diagnóstico claro e serviço bem feito")).first()).toBeVisible()

  await page.goto(leadUrl)
  const after = page.getByRole("complementary", { name: "Resumo do lead" })
  await expect(after.getByText("Modelo pronto", { exact: true })).toBeVisible()
  await expect(after.getByRole("link", { name: "Ver protótipo" })).toBeVisible()
})
