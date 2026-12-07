import type { Metadata, Viewport } from "next"
import { connection } from "next/server"
import { resolveAppUrl } from "@/lib/app-url"
import "./globals.css"

export const metadata: Metadata = {
  metadataBase: new URL(resolveAppUrl() ?? "http://localhost:3000"),
  title: { default: "LeadStudio AI", template: "%s · LeadStudio AI" },
  description: "Prospecção inteligente e criação de websites premium com IA.",
  // Painel privado: não indexável por padrão. Páginas públicas sobrescrevem.
  robots: { index: false, follow: false },
  // Ícone do painel por configuração (não por arquivo em app/): assim os sites
  // publicados, que definem o próprio ícone, não herdam o do LeadStudio.
  icons: { icon: [{ url: "/leadstudio-icon.svg", type: "image/svg+xml" }] },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e0f11" },
    { media: "(prefers-color-scheme: light)", color: "#fcfff7" },
  ],
}

/**
 * Layout raiz mínimo: serve o painel e os sites publicados. Fontes, tema e
 * provedores do painel ficam em AdminRoot (ver components/admin-root.tsx).
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Toda página é renderizada por requisição: a CSP usa um nonce novo a cada
  // resposta, e páginas pré-geradas (ex.: 404) sairiam sem ele.
  await connection()
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className="min-h-dvh">{children}</body>
    </html>
  )
}
