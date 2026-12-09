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

test("sem worker, a IA não é oferecida e o site por modelo pronto é criado", async ({ page, browser }) => {
  await signUpAndConfirm(page, "Gil Gerador", `gil-${run}@e2e.test`)
  await page.getByLabel("Nome da organização").fill(`Gen ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))

  await page.goto(`/o/${slug}/leads?view=list`)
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
  // Admin vê o motivo e como resolver.
  await expect(site.getByText("Geração com IA indisponível.")).toBeVisible()
  await expect(site.getByText(/Orçamento de IA do mês/)).toBeVisible()

  await page.getByRole("link", { name: "Protótipos" }).first().click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes$`))
  await expect(page.getByText("Nenhum protótipo ainda")).toBeVisible()
  await expect(page.getByText("Nenhuma geração solicitada.")).toBeVisible()

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()
  expect(results.violations).toEqual([])

  await page.goto(leadUrl)
  await page.getByRole("complementary", { name: "Resumo do lead" }).getByRole("button", { name: "Criar site com modelo pronto" }).click()
  const templates = page.getByRole("dialog", { name: "Escolha um modelo de site" })
  await templates.getByText("Editorial", { exact: true }).click()
  await expect(templates.getByRole("radio", { name: /^Editorial/ })).toBeChecked()
  await templates.getByRole("button", { name: "Criar site", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/prototypes/[0-9a-f-]{36}$`), { timeout: 20_000 })
  await expect(page.getByText(/Criada a partir de modelo pronto/)).toBeVisible()
  await expect(page.getByText("Seu carro em boas mãos").or(page.getByText("Diagnóstico claro e serviço bem feito")).first()).toBeVisible()
  // Modelo premium: seções extras (como funciona e perguntas frequentes).
  await expect(page.getByRole("heading", { name: "Como funciona" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Perguntas frequentes" })).toBeVisible()

  // Link público para o cliente: abre sem login, conta a visualização e pode ser revogado.
  const prototypeUrl = page.url()
  await page.getByLabel("Validade").selectOption("7")
  await page.getByRole("button", { name: "Criar link" }).click()
  const shareInput = page.getByLabel("Link criado")
  await expect(shareInput).toHaveValue(/\/p\/[0-9a-f]{64}$/)
  const shareUrl = await shareInput.inputValue()

  const visitor = await browser.newContext()
  const client = await visitor.newPage()
  await client.goto(shareUrl)
  await expect(client.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(client.getByText("Prévia do protótipo, ainda não publicada")).toBeVisible()
  await expect(client.getByRole("link", { name: /Ver contato|Pedir orçamento/ }).first()).toHaveAttribute("href", /#contato$/)
  await expect(client.getByRole("link", { name: "Entrar" })).toHaveCount(0)
  const shared = await new AxeBuilder({ page: client }).withTags(["wcag2a", "wcag2aa"]).analyze()
  expect(shared.violations).toEqual([])

  await page.goto(prototypeUrl)
  await expect(page.getByText("Aberto 1 vez", { exact: false })).toBeVisible()
  // Depois de recarregar, o link ativo continua disponível para copiar (cifrado no servidor).
  const links = page.getByRole("list", { name: "Links criados" })
  await expect(links.getByRole("link", { name: "Ver site" })).toHaveAttribute("href", shareUrl)
  await expect(links.getByRole("button", { name: "Copiar link" })).toBeVisible()
  await page.getByRole("button", { name: "Revogar" }).click()
  await expect(page.getByText("Revogado", { exact: true })).toBeVisible()
  await expect(links.getByRole("link", { name: "Ver site" })).toHaveCount(0)
  await client.reload()
  await expect(client.getByRole("heading", { name: "Protótipo indisponível" })).toBeVisible()
  await visitor.close()

  await page.goto(leadUrl)
  const after = page.getByRole("complementary", { name: "Resumo do lead" })
  await expect(after.getByText("Modelo pronto", { exact: true })).toBeVisible()
  await expect(after.getByRole("link", { name: "Ver protótipo" })).toBeVisible()

  // Diretrizes de IA: importar uma skill .md, desativar e excluir.
  await page.getByRole("link", { name: "Configurações" }).first().click()
  await page.getByRole("navigation", { name: "Seções das configurações" }).getByRole("link", { name: "Diretrizes de IA" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}/settings/guidelines$`))
  await expect(page.getByText("Nenhuma diretriz ainda")).toBeVisible()
  await page.getByRole("button", { name: "Nova diretriz" }).click()
  await page.getByLabel("Arquivo de skill").setInputFiles({
    name: "oficinas.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("---\nname: oficinas-mecanicas\ndescription: Sites de oficinas\n---\n# Oficinas\nMostre os serviços sem inventar preços.\n"),
  })
  await expect(page.getByLabel("Título")).toHaveValue("Oficinas mecanicas")
  await expect(page.getByLabel("Diretriz", { exact: true })).toHaveValue("# Oficinas\nMostre os serviços sem inventar preços.")
  await page.getByText("Automotivo", { exact: true }).click()
  await page.getByRole("button", { name: "Salvar diretriz" }).click()
  const guidelines = page.getByRole("list", { name: "Diretrizes" })
  await expect(guidelines.getByRole("heading", { name: "Oficinas mecanicas" })).toBeVisible()
  await expect(guidelines.getByText("oficinas.md")).toBeVisible()
  await expect(guidelines.getByText("Automotivo", { exact: true })).toBeVisible()
  const guidelinesA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()
  expect(guidelinesA11y.violations).toEqual([])

  await guidelines.getByRole("switch").click()
  await expect(guidelines.getByText("Desativada", { exact: true })).toBeVisible()
  // O interruptor muda na hora; espera o servidor confirmar antes de recarregar.
  await expect(page.getByText("Diretriz desativada.")).toBeVisible()
  await page.reload()
  await expect(page.getByRole("list", { name: "Diretrizes" }).getByText("Desativada", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Excluir Oficinas mecanicas" }).click()
  await page.getByRole("dialog", { name: "Excluir diretriz?" }).getByRole("button", { name: "Excluir" }).click()
  await expect(page.getByText("Nenhuma diretriz ainda")).toBeVisible()
})
