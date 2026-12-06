import { createHmac } from "node:crypto"
import { expect, type Page } from "@playwright/test"

/** Mailpit (Supabase CLI) — caixa de entrada local de e-mails de teste. */
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324"

interface MailpitSummary {
  ID: string
  Subject: string
}

export async function waitForEmailLink(to: string, subjectIncludes: string, pathIncludes: string): Promise<string> {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)
    if (res.ok) {
      const body = (await res.json()) as { messages?: MailpitSummary[] }
      const message = body.messages?.find((m) => m.Subject.includes(subjectIncludes))
      if (message) {
        const detail = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${message.ID}`)).json()) as { HTML: string }
        const href = [...detail.HTML.matchAll(/href="([^"]+)"/g)]
          .map((m) => (m[1] ?? "").replaceAll("&amp;", "&"))
          .find((h) => h.includes(pathIncludes))
        if (href) return href
      }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`E-mail "${subjectIncludes}" para ${to} não recebido`)
}

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const clean = input.replace(/=+$/, "").toUpperCase()
  let bits = ""
  for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, "0")
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

/** TOTP RFC 6238 (SHA-1, 6 dígitos, 30 s). */
export function totp(secret: string, timestamp = Date.now()): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 1000 / 30)))
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest()
  const offset = (hmac[hmac.length - 1] ?? 0) & 0xf
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return code.toString().padStart(6, "0")
}

/** Aguarda a próxima janela TOTP (evita reutilização do mesmo código). */
export async function nextTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000)
  await new Promise((r) => setTimeout(r, remaining + 500))
}

export const PASSWORD = "SenhaForte2026!x"

/** IP de teste exclusivo: cada cadastro simula um cliente diferente (o limite de cadastros por IP continua valendo). */
function testClientIp(): string {
  const r = () => Math.floor(Math.random() * 250) + 1
  return `10.${String(r())}.${String(r())}.${String(r())}`
}

export async function signUpAndConfirm(page: Page, name: string, email: string) {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": testClientIp() })
  await page.goto("/signup")
  await page.getByLabel("Nome completo").fill(name)
  await page.getByLabel("E-mail de trabalho").fill(email)
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD)
  await page.getByRole("checkbox").check()
  await page.getByRole("button", { name: "Criar conta" }).click()
  await expect(page).toHaveURL(/\/verify-email/, { timeout: 20_000 })
  const link = await waitForEmailLink(email, "Confirme seu e-mail", "/auth/confirm")
  await page.goto(link)
}

export async function signIn(page: Page, email: string) {
  await page.goto("/login")
  await page.getByLabel("E-mail").fill(email)
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD)
  await page.getByRole("button", { name: "Entrar" }).click()
  // Aguarda a conclusão do login antes de qualquer navegação seguinte.
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20_000 })
}

export async function signOut(page: Page) {
  await page.context().clearCookies()
}
