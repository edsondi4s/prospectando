import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import { getAssurance } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { MfaSection } from "./mfa-section"
import { PasswordSection } from "./password-section"
import { SessionsSection } from "./sessions-section"

export const metadata: Metadata = { title: "Segurança" }

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ mfa?: string; org?: string }> }) {
  const params = await searchParams
  const supabase = await createClient()
  const [factors, sessions, aal] = await Promise.all([
    supabase.auth.mfa.listFactors(),
    supabase.rpc("list_my_sessions"),
    getAssurance(),
  ])
  const verified = (factors.data?.totp ?? [])
    .filter((f) => f.status === "verified")
    .map((f) => ({ id: f.id, name: (f.friendly_name ?? "Autenticador").replace(/ · [a-z0-9]+$/, ""), createdAt: f.created_at }))

  return (
    <div className="grid gap-8">
      {params.mfa === "required" ? (
        <Alert tone="warning" title="MFA obrigatório">
          A organização {params.org ? <strong>{params.org}</strong> : null} exige verificação em duas etapas. Ative um autenticador
          abaixo para continuar.
        </Alert>
      ) : null}
      <PasswordSection />
      <MfaSection factors={verified} sessionIsAal2={aal.current === "aal2"} />
      <SessionsSection sessions={sessions.data ?? []} loadError={Boolean(sessions.error)} />
    </div>
  )
}
