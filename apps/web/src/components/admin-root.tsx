import { headers } from "next/headers"
import { newsreader, poppins } from "@/app/fonts"
import { Providers } from "@/components/providers"

/**
 * Base de toda tela do painel: fontes (Poppins e Newsreader), tema, toasts e
 * tooltips. Fica fora do layout raiz de propósito: o Next carrega o JS e
 * pré-carrega as fontes de tudo o que o layout raiz importa, e os sites
 * publicados (mesmo app, outro domínio) não usam nada disso.
 */
export async function AdminRoot({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined
  return (
    <>
      <style href="leadstudio-admin-fonts" precedence="default">
        {`:root{--font-poppins:${poppins.style.fontFamily};--font-newsreader:${newsreader.style.fontFamily}}`}
      </style>
      <Providers nonce={nonce}>{children}</Providers>
    </>
  )
}
