import { Alert } from "@leadstudio/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { CheckCircle2 } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { AdminRoot } from "@/components/admin-root"
import { Logo } from "@/components/logo"
import { CHECKOUT_SESSION, loadClaim } from "@/lib/client-claim"
import { ClaimForm } from "./claim-form"

export const metadata: Metadata = { title: "Ative o painel do seu site", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/**
 * Para onde o Stripe leva o cliente depois de pagar: cria a senha do painel
 * do cliente (com o e-mail do pagamento sugerido).
 */
export default async function ActivatePage({ searchParams }: { searchParams: Promise<{ s?: string; site?: string }> }) {
  const { s, site } = await searchParams
  const claim = s && site && CHECKOUT_SESSION.test(s) ? await loadClaim(site, s) : null
  return (
    <AdminRoot>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-12">
        <Logo />
        {!claim || !s || !site ? (
          <Alert tone="warning" title="Não encontramos este pagamento">
            Se você acabou de pagar, aguarde um minuto e recarregue a página. Se o problema continuar, fale com a agência que fez o seu site.
          </Alert>
        ) : claim.claimed ? (
          <Card>
            <CardHeader>
              <CardTitle>Seu painel já está ativo</CardTitle>
              <CardDescription>Entre com o e-mail e a senha que você cadastrou.</CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <Link href="/login?next=/cliente" className="text-sm font-medium text-primary-text underline underline-offset-2">Entrar no painel do meu site</Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-sm font-medium text-success-text">
                <CheckCircle2 aria-hidden className="size-4" /> Pagamento confirmado
              </div>
              <CardTitle className="text-xl">Crie o acesso ao painel do seu site</CardTitle>
              <CardDescription>
                {claim.siteName} · feito por {claim.agencyName}. No painel, você edita textos, fotos, contatos e o catálogo, e acompanha as visitas.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <ClaimForm site={site} session={s} suggestedEmail={claim.email ?? ""} agencyName={claim.agencyName} />
            </CardContent>
          </Card>
        )}
      </main>
    </AdminRoot>
  )
}
