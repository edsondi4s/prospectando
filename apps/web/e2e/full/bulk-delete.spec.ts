import { expect, test, type Page } from "@playwright/test"
import { signUpAndConfirm } from "./helpers"

/**
 * Exclusão em lote contra Supabase real: seleção de vários protótipos e de
 * vários leads (com os sites deles), lixeira e exclusão definitiva.
 */
test.describe.configure({ mode: "serial" })

const run = `${Date.now().toString(36)}b`
const slug = `bulk-${run}`

async function createLead(page: Page, name: string, withSite: boolean) {
  await page.goto(`/o/${slug}/leads?view=list`)
  await page.getByRole("button", { name: "Novo lead" }).click()
  const dialog = page.getByRole("dialog", { name: "Novo lead" })
  await dialog.getByLabel("Nome da empresa").fill(name)
  await dialog.getByRole("button", { name: "Criar lead" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/leads/[0-9a-f-]{36}$`))
  if (withSite) {
    await page.getByRole("complementary", { name: "Resumo do lead" }).getByRole("button", { name: "Criar site com modelo pronto" }).click()
    const templates = page.getByRole("dialog", { name: "Escolha um modelo de site" })
    await templates.getByText("Essencial", { exact: true }).click()
    await expect(templates.getByRole("radio", { name: /^Essencial/ })).toBeChecked()
    await templates.getByRole("button", { name: "Criar site", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes/[0-9a-f-]{36}$`), { timeout: 20_000 })
  }
}

test("seleciona e exclui vários protótipos e vários leads", async ({ page }) => {
  await signUpAndConfirm(page, "Bia Lote", `bia-${run}@e2e.test`)
  await page.getByLabel("Nome da organização").fill(`Lote ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))

  await createLead(page, "Alfa Pães", true)
  await createLead(page, "Beta Motos", true)
  await createLead(page, "Gama Flores", true)
  await createLead(page, "Delta Pets", false)

  // Protótipos: exclui dois de três; os leads continuam.
  await page.goto(`/o/${slug}/prototypes`)
  // Busca pelo cliente (sem acento e maiúsculas) e volta à lista completa.
  await page.getByRole("searchbox", { name: "Buscar protótipos" }).fill("alfa paes")
  await expect(page).toHaveURL(/q=alfa\+paes/)
  await expect(page.getByRole("checkbox", { name: /Selecionar .*Beta Motos/ })).toHaveCount(0)
  await expect(page.getByRole("checkbox", { name: /Selecionar .*Alfa Pães/ })).toBeVisible()
  await page.getByRole("button", { name: "Limpar filtros" }).click()
  await expect(page.getByRole("checkbox", { name: /Selecionar .*Beta Motos/ })).toBeVisible()
  // O nome do protótipo inclui o nome do negócio.
  await page.getByRole("checkbox", { name: /Selecionar .*Alfa Pães/ }).check()
  await page.getByRole("checkbox", { name: /Selecionar .*Beta Motos/ }).check()
  const bar = page.getByRole("region", { name: "Ações para os itens selecionados" })
  await expect(bar.getByText("2 protótipos selecionados")).toBeVisible()
  await bar.getByRole("button", { name: "Excluir" }).click()
  const protoDialog = page.getByRole("dialog", { name: "Excluir 2 protótipos?" })
  await expect(protoDialog.getByRole("button", { name: "Excluir definitivamente" })).toBeDisabled()
  await protoDialog.getByRole("checkbox").check()
  await protoDialog.getByRole("button", { name: "Excluir definitivamente" }).click()
  await expect(page.getByText("2 protótipos excluídos.")).toBeVisible()
  // Confere na lista de protótipos (o nome do lead também aparece em "Gerações recentes").
  await expect(page.getByRole("checkbox", { name: /Selecionar .*Gama Flores/ })).toBeVisible()
  await expect(page.getByRole("checkbox", { name: /Selecionar .*(Alfa Pães|Beta Motos)/ })).toHaveCount(0)

  // Leads: "selecionar todos" + desmarcar um; exclusão definitiva leva o site junto.
  await page.goto(`/o/${slug}/leads?view=list`)
  await page.getByRole("checkbox", { name: "Selecionar todos os leads desta página" }).check()
  await page.getByRole("checkbox", { name: "Selecionar Alfa Pães" }).uncheck()
  await page.getByRole("checkbox", { name: "Selecionar Beta Motos" }).uncheck()
  await expect(bar.getByText("2 leads selecionados")).toBeVisible()
  await bar.getByRole("button", { name: "Excluir" }).click()
  const leadDialog = page.getByRole("dialog", { name: "Excluir 2 leads?" })
  await expect(leadDialog.getByText(/1 site criado para eles/)).toBeVisible()
  await leadDialog.getByRole("checkbox").check()
  await leadDialog.getByRole("button", { name: "Excluir definitivamente" }).click()
  await expect(page.getByText("2 leads excluídos junto com 1 site.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Gama Flores" })).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Delta Pets" })).toHaveCount(0)

  // Lixeira em lote: reversível.
  await page.getByRole("checkbox", { name: "Selecionar Alfa Pães" }).check()
  await bar.getByRole("button", { name: "Excluir" }).click()
  await page.getByRole("dialog", { name: "Excluir 1 lead?" }).getByRole("button", { name: "Mover para a lixeira" }).click()
  await expect(page.getByText("1 lead movido para a lixeira.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Alfa Pães" })).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Beta Motos" })).toBeVisible()

  // Nada sobrou de protótipo dos leads excluídos.
  await page.goto(`/o/${slug}/prototypes`)
  await expect(page.getByText("Nenhum protótipo ainda")).toBeVisible()
})
