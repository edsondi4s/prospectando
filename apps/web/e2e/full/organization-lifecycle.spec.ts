import { expect, test } from "@playwright/test"
import { nextTotpWindow, signIn, signOut, signUpAndConfirm, totp } from "./helpers"

/**
 * Fluxo completo multi-tenant contra Supabase real (CI):
 * cadastro → confirmação → organização → convite → aceite → RBAC → MFA → auditoria.
 */
test.describe.configure({ mode: "serial" })

const run = Date.now().toString(36)
const admin = { name: "Ana Admin", email: `admin-${run}@e2e.test` }
const member = { name: "Bruno Dev", email: `dev-${run}@e2e.test` }
const outsider = { name: "Carla Fora", email: `fora-${run}@e2e.test` }
const slug = `org-${run}`
let inviteLink = ""
let mfaSecret = ""

test("admin cria conta, confirma e-mail e cria organização", async ({ page }) => {
  await signUpAndConfirm(page, admin.name, admin.email)
  await expect(page).toHaveURL(/\/onboarding/)
  await page.getByLabel("Nome da organização").fill(`Org ${run}`)
  await page.getByLabel("Identificador").fill(slug)
  await page.getByRole("button", { name: "Criar organização" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Olá, Ana")
})

test("admin convida membro como desenvolvedor", async ({ page }) => {
  await signIn(page, admin.email)
  await page.goto(`/o/${slug}/settings/members`)
  await page.getByRole("button", { name: "Convidar" }).click()
  await page.getByLabel("E-mail").fill(member.email)
  await page.getByLabel("Papel").selectOption("developer")
  await page.getByRole("button", { name: "Criar convite" }).click()
  inviteLink = await page.getByLabel("Link do convite").inputValue()
  expect(inviteLink).toMatch(/\/invite\/[0-9a-f]{64}$/)
  await page.keyboard.press("Escape")
  await expect(page.getByText(member.email)).toBeVisible()
})

test("outro usuário não consegue aceitar o convite nem ver a organização", async ({ page }) => {
  await signUpAndConfirm(page, outsider.name, outsider.email)
  await page.goto(inviteLink)
  await expect(page.getByText("E-mail diferente")).toBeVisible()
  await expect(page.getByRole("button", { name: "Aceitar convite" })).toHaveCount(0)
  const response = await page.goto(`/o/${slug}`)
  expect(response?.status()).toBe(404)
})

test("membro aceita convite e respeita o RBAC de desenvolvedor", async ({ page }) => {
  await signUpAndConfirm(page, member.name, member.email)
  await page.goto(inviteLink)
  await page.getByRole("button", { name: "Aceitar convite" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))
  await expect(page.getByText("você atua como Desenvolvedor")).toBeVisible()

  await page.goto(`/o/${slug}/settings/members`)
  await expect(page.getByRole("button", { name: "Convidar" })).toHaveCount(0)
  const audit = await page.goto(`/o/${slug}/settings/audit`)
  expect(audit?.status()).toBe(404)
  await page.goto(`/o/${slug}/settings`)
  await expect(page.getByLabel("Nome")).toBeDisabled()
})

test("admin altera papel, ativa MFA e exige MFA na organização", async ({ page }) => {
  await signOut(page)
  await signIn(page, admin.email)
  await page.goto(`/o/${slug}/settings/members`)
  await page.getByRole("button", { name: `Ações para ${member.name}` }).click()
  await page.getByRole("menuitemradio", { name: "Comercial" }).click()
  await expect(page.getByText("Papel atualizado.")).toBeVisible()

  await page.goto("/account/security")
  await page.getByRole("button", { name: "Adicionar autenticador" }).click()
  await page.getByRole("button", { name: "Continuar" }).click()
  await page.getByText("Não consegue ler o QR code?").click()
  mfaSecret = (await page.locator("details code").textContent())?.trim() ?? ""
  expect(mfaSecret).toMatch(/^[A-Z2-7]+=*$/)
  await page.getByLabel("Código de 6 dígitos").fill(totp(mfaSecret))
  await page.getByRole("button", { name: "Ativar" }).click()
  await expect(page.getByText("Verificação em duas etapas ativada.")).toBeVisible()

  await page.goto(`/o/${slug}/settings`)
  await page.getByRole("switch").click()
  await page.getByRole("button", { name: "Salvar alterações" }).click()
  await expect(page.getByText("Organização atualizada.")).toBeVisible()

  await page.goto(`/o/${slug}/settings/audit`)
  await expect(page.getByRole("cell", { name: "Convite aceito" })).toBeVisible()
  await expect(page.getByRole("cell", { name: "Papel alterado" })).toBeVisible()
  await expect(page.getByRole("cell", { name: "Organização atualizada" })).toBeVisible()
})

test("novo login do admin exige o código MFA", async ({ page }) => {
  await signOut(page)
  await signIn(page, admin.email)
  await expect(page).toHaveURL(/\/mfa\?next=/)
  await nextTotpWindow()
  await page.getByLabel("Código").fill(totp(mfaSecret))
  await page.getByRole("button", { name: "Verificar" }).click()
  await expect(page).toHaveURL(new RegExp(`/o/${slug}$`))
})

test("membro sem MFA é direcionado a configurar o MFA", async ({ page }) => {
  await signOut(page)
  await signIn(page, member.email)
  await page.goto(`/o/${slug}`)
  await expect(page).toHaveURL(/\/account\/security\?mfa=required/)
  await expect(page.getByText("MFA obrigatório")).toBeVisible()
})
