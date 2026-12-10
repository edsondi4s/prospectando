import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Logo } from "@/components/logo"
import { SignOutButton } from "@/components/sign-out-button"
import { getMyOrganizations, requireUser } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { CreateOrganizationForm } from "./create-organization-form"

export const metadata: Metadata = { title: "Criar organização" }

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams
  const user = await requireUser("/onboarding")
  const organizations = await getMyOrganizations()
  const first = organizations[0]
  if (first && params.new !== "1") redirect(`/o/${first.slug}`)
  // Cliente de uma agência (acesso a um site) usa só o painel do cliente:
  // não cria organização nem vê o painel da agência.
  if (!first) {
    const { data: clientSites } = await (await createClient()).rpc("my_client_sites")
    if (clientSites && clientSites.length > 0) redirect("/cliente")
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-4 py-5 sm:px-8">
        <Logo />
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="hidden sm:inline">{user.email}</span>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-24">
        <h1 className="font-display font-medium tracking-[-0.02em] text-3xl leading-tight">Crie sua organização</h1>
        <p className="mt-2 mb-8 text-sm text-muted-foreground">
          A organização reúne sua equipe, leads, protótipos e configurações. Os dados são isolados das demais organizações.
        </p>
        <CreateOrganizationForm />
        {first ? (
          <Link href={`/o/${first.slug}`} className="mt-6 text-sm text-muted-foreground hover:text-foreground">
            ← Voltar para {first.name}
          </Link>
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">
            Recebeu um convite? Abra o link enviado por e-mail para entrar na organização existente.
          </p>
        )}
      </main>
    </div>
  )
}
