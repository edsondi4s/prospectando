import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { signUpAndConfirm } from "./helpers"

/**
 * Etapa 4 contra Supabase real, SEM worker de IA rodando: a interface deve
 * declarar o gerador indisponível (nada de dados simulados) e a página de
 * protótipos deve exibir o estado vazio.
 */
test.describe.configure({ mode: "serial" })

const run = `${Date.now().toString(36)}g`
const slug = `gen-${run}`

test("sem worker, o gerador aparece indisponível e protótipos estão vazios", async ({ page }) => {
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

  const site = page.getByRole("complementary", { name: "Resumo do lead" })
  await expect(site.getByText("Nenhum site gerado para este lead ainda.")).toBeVisible()
  await expect(site.getByRole("button", { name: "Gerar site" })).toBeDisabled()
  await expect(site.getByText(/gerador de sites está indisponível/)).toBeVisible()
  await expect(site.getByText(/Orçamento de IA do mês/)).toBeVisible()

  await page.getByRole("link", { name: "Protótipos" }).first().click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes$`))
  await expect(page.getByText("Nenhum protótipo ainda")).toBeVisible()
  await expect(page.getByText("Nenhuma geração solicitada.")).toBeVisible()

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()
  expect(results.violations).toEqual([])
})
