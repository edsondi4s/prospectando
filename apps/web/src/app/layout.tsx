import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { Providers } from "@/components/providers"
import { newsreader, poppins } from "./fonts"
import "./globals.css"

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: { default: "LeadStudio AI", template: "%s · LeadStudio AI" },
  description: "Prospecção inteligente e criação de websites premium com IA.",
  // Painel privado: não indexável por padrão. Páginas públicas sobrescrevem.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e0f11" },
    { media: "(prefers-color-scheme: light)", color: "#fcfff7" },
  ],
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined
  return (
    <html lang="pt-BR" className={`${poppins.variable} ${newsreader.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  )
}
