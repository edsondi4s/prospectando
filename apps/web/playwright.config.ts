import { defineConfig, devices } from "@playwright/test"

/**
 * Dois conjuntos:
 * - public: não depende de backend (Supabase apontado para endereço inacessível).
 *   Valida renderização, headers de segurança, redirecionamentos, validação de
 *   formulários, responsividade e acessibilidade.
 * - full (E2E_FULL=1): fluxo completo contra a stack Supabase local
 *   (`supabase start`) com Mailpit/Inbucket — executado no CI.
 */
const full = process.env.E2E_FULL === "1"
const port = Number(process.env.E2E_PORT ?? 3100)
const baseURL = `http://localhost:${port}`

const launchOptions = process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: !full,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "off", launchOptions },
  projects: full
    ? [{ name: "full", testMatch: /full\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"] } }]
    : [
        { name: "public-desktop", testMatch: /public\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
        { name: "public-mobile", testMatch: /public\/responsive\.spec\.ts/, use: { ...devices["Pixel 7"] } },
      ],
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    url: `${baseURL}/robots.txt`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: full
      ? {}
      : {
          NEXT_PUBLIC_APP_URL: baseURL,
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:59999",
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_placeholder_not_a_secret",
          LOG_LEVEL: "warn",
        },
  },
})
