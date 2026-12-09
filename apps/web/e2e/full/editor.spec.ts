import { expect, test, type Page } from "@playwright/test"
import { signUpAndConfirm } from "./helpers"

/**
 * Editor de sites contra Supabase real: troca de modelo de seção, edição de
 * texto com salvamento automático (persistido após recarregar), visibilidade
 * por tela, nova seção a partir de modelo, SEO automático, pixel por ID,
 * script com aprovação e conflito de revisão entre duas abas.
 */
test.describe.configure({ mode: "serial" })

/** Abre um painel do acordeão do editor (clicar no que já está aberto o fecharia). */
async function openPanel(page: Page, name: string) {
  const trigger = page.getByRole("complementary", { name: "Painéis do editor" }).getByRole("button", { name, exact: true })
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click()
  await expect(trigger).toHaveAttribute("aria-expanded", "true")
}

const run = `${Date.now().toString(36)}ed`
const slug = `ed-${run}`

test("edita, salva e recarrega o site; conflito entre abas é detectado", async ({ page }) => {
  await signUpAndConfirm(page, "Edu Editor", `edu-${run}@e2e.test`)
  await page.getByLabel("Nome da organização").fill(`Ed ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))

  await page.goto(`/o/${slug}/leads?view=list`)
  await page.getByRole("button", { name: "Novo lead" }).click()
  const dialog = page.getByRole("dialog", { name: "Novo lead" })
  await dialog.getByLabel("Nome da empresa").fill("Oficina Central")
  await dialog.getByRole("button", { name: "Criar lead" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/leads/[0-9a-f-]{36}$`))
  await page.getByRole("complementary", { name: "Resumo do lead" }).getByRole("button", { name: "Criar site com modelo pronto" }).click()
  const templates = page.getByRole("dialog", { name: "Escolha um modelo de site" })
  await templates.getByText("Essencial", { exact: true }).click()
  await expect(templates.getByRole("radio", { name: /^Essencial/ })).toBeChecked()
  await templates.getByRole("button", { name: "Criar site", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes/[0-9a-f-]{36}$`), { timeout: 20_000 })
  const prototypeUrl = page.url()

  await page.getByRole("link", { name: "Editar site" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes/[0-9a-f-]{36}/edit$`))
  const preview = page.getByRole("main", { name: "Pré-visualização do site" })
  await expect(page.getByText("Salvo", { exact: true })).toBeVisible()

  // Seleciona a 2ª seção (Sobre), troca o modelo e o título.
  await preview.locator("[data-section-id]").nth(1).click()
  const inspector = page.getByRole("complementary", { name: "Seção selecionada" })
  await expect(inspector.getByRole("heading", { name: "Sobre" })).toBeVisible()
  await inspector.getByRole("button", { name: /Só texto/ }).click()
  await inspector.getByLabel("Título", { exact: true }).fill("Nossa oficina no bairro")
  await expect(preview.getByRole("heading", { name: "Nossa oficina no bairro" })).toBeVisible()
  await inspector.getByLabel("Ocultar no computador").click()
  await expect(page.getByText("Salvo", { exact: true })).toBeVisible({ timeout: 15_000 })

  // Nova seção a partir de modelo.
  await openPanel(page, "Seções")
  await page.getByRole("button", { name: "Adicionar seção" }).click()
  const add = page.getByRole("dialog", { name: "Adicionar seção" })
  await add.getByRole("button", { name: /Perguntas frequentes/ }).click()
  await page.getByRole("dialog").getByRole("button", { name: /^Cards/ }).click()
  await expect(preview.getByRole("heading", { name: "Perguntas frequentes" })).toBeVisible()

  // SEO automático.
  await openPanel(page, "Páginas e SEO")
  await page.getByLabel("Título no Google").fill("x")
  await page.getByRole("button", { name: "Corrigir automaticamente" }).click()
  await expect(page.getByLabel("Título no Google")).toHaveValue(/Oficina Central/)
  await expect(page.getByText("Salvo", { exact: true })).toBeVisible({ timeout: 15_000 })

  // Persistiu: recarrega o editor.
  await page.reload()
  await expect(preview.getByRole("heading", { name: "Nossa oficina no bairro" })).toBeVisible()
  await expect(preview.getByRole("heading", { name: "Perguntas frequentes" })).toBeVisible()
  await openPanel(page, "Seções")
  await expect(page.getByRole("list", { name: "Seções da página" }).getByText("Só texto")).toBeVisible()

  // Pixel por ID e script com aprovação (admin).
  await openPanel(page, "Pixels e scripts")
  await page.getByLabel("Google Analytics 4").fill("<script>")
  await expect(page.getByText(/Formato inválido/).first()).toBeVisible()
  await page.getByLabel("Google Analytics 4").fill("G-E2E12345")
  await page.getByRole("region", { name: "Pixels e scripts" }).getByRole("button", { name: "Salvar" }).first().click()
  await expect(page.getByText("Integração salva.")).toBeVisible()
  await page.getByRole("button", { name: "Novo script" }).click()
  const scriptDialog = page.getByRole("dialog", { name: "Novo script" })
  await scriptDialog.getByLabel("Nome").fill("Chat")
  await scriptDialog.getByLabel("Código JavaScript").fill('load("https://widget.example.com/chat.js")')
  await expect(scriptDialog.getByText(/origens não declaradas: https:\/\/widget\.example\.com/)).toBeVisible()
  await scriptDialog.getByLabel(/Origens externas/).fill("https://widget.example.com")
  await scriptDialog.getByRole("button", { name: "Salvar script" }).click()
  await expect(page.getByText("aguardando aprovação")).toBeVisible()
  await page.getByRole("button", { name: "Aprovar e ativar" }).click()
  await expect(page.getByText("ativo", { exact: true })).toBeVisible()

  // Conflito: outra aba salva primeiro; esta não sobrescreve.
  const other = await page.context().newPage()
  await other.goto(page.url())
  await other.getByRole("main", { name: "Pré-visualização do site" }).locator("[data-section-id]").first().click()
  await other.getByRole("complementary", { name: "Seção selecionada" }).getByLabel("Título principal").fill("Título salvo pela outra aba")
  await expect(other.getByText("Salvo", { exact: true })).toBeVisible({ timeout: 15_000 })
  await other.close()

  await openPanel(page, "Seções")
  await preview.locator("[data-section-id]").first().click()
  await page.getByRole("complementary", { name: "Seção selecionada" }).getByLabel("Título principal").fill("Título desta aba")
  await expect(page.getByText("Conflito de edição")).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole("button", { name: "Recarregar a versão mais recente" })).toBeVisible()

  // A versão salva é a da outra aba.
  await page.goto(prototypeUrl)
  await expect(page.getByText("Título salvo pela outra aba")).toBeVisible()
})
