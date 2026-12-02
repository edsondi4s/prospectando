import { safeRedirectPath } from "@leadstudio/security"
import { ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { AuthHeading } from "@/components/auth-heading"
import { SignOutButton } from "@/components/sign-out-button"
import { requireUser } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { MfaChallengeForm } from "./form"

export const metadata: Metadata = { title: "Verificação em duas etapas" }

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next: rawNext } = await searchParams
  const next = safeRedirectPath(rawNext, "/onboarding")
  await requireUser(`/mfa?next=${encodeURIComponent(next)}`)
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.listFactors()
  const factors = (data?.totp ?? []).filter((f) => f.status === "verified")
  if (factors.length === 0) redirect(next)

  return (
    <>
      <div className="mb-6 flex size-11 items-center justify-center rounded-xl border border-border bg-surface-2 text-primary-text">
        <ShieldCheck aria-hidden className="size-5" />
      </div>
      <AuthHeading
        title="Verificação em duas etapas"
        description="Digite o código de 6 dígitos exibido no seu aplicativo autenticador."
      />
      <MfaChallengeForm
        factors={factors.map((f) => ({ id: f.id, name: f.friendly_name ?? "Autenticador" }))}
        next={next}
      />
      <div className="mt-6 text-sm text-muted-foreground">
        Não consegue acessar? <SignOutButton variant="link" label="Sair e entrar com outra conta" />
      </div>
    </>
  )
}
