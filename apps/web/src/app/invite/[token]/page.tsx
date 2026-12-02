import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { ROLE_DESCRIPTIONS, ROLE_LABELS, isOrgRole } from "@leadstudio/security"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Logo } from "@/components/logo"
import { SignOutButton } from "@/components/sign-out-button"
import { requireUser } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { AcceptInvitationButton } from "./accept-button"

export const metadata: Metadata = { title: "Convite" }

const STATUS_MESSAGES = {
  accepted: "Este convite já foi utilizado.",
  revoked: "Este convite foi revogado pelo administrador.",
  expired: "Este convite expirou. Peça um novo ao administrador.",
} as const

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f]{64}$/.test(token)) notFound()
  const user = await requireUser(`/invite/${token}`)
  const supabase = await createClient()
  const { data } = await supabase.rpc("get_invitation", { p_token: token })
  const invitation = data?.[0]
  if (!invitation || !isOrgRole(invitation.role)) notFound()

  const emailMatches = invitation.email.toLowerCase() === (user.email ?? "").toLowerCase()

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-12">
      <Logo />
      <Card>
        <CardHeader>
          <CardDescription>Você foi convidado para</CardDescription>
          <CardTitle className="text-xl">{invitation.organization_name}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center gap-2 text-sm">
            Papel: <Badge tone="primary">{ROLE_LABELS[invitation.role]}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[invitation.role]}</p>
          {invitation.status !== "pending" ? (
            <Alert tone="warning">{STATUS_MESSAGES[invitation.status]}</Alert>
          ) : !emailMatches ? (
            <Alert tone="warning" title="E-mail diferente">
              O convite foi enviado para <strong>{invitation.email}</strong>, mas você entrou como{" "}
              <strong>{user.email}</strong>. Saia e entre com a conta correta.
            </Alert>
          ) : null}
        </CardContent>
        <CardFooter className="justify-between">
          <SignOutButton label="Trocar de conta" />
          {invitation.status === "pending" && emailMatches ? <AcceptInvitationButton token={token} /> : null}
        </CardFooter>
      </Card>
    </main>
  )
}
