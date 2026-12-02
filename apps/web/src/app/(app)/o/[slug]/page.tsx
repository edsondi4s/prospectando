import { ROLE_LABELS, permissionsFor } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { PageHeader } from "@leadstudio/ui/page-header"
import { CheckCircle2, CircleDashed, CircleSlash, ShieldAlert, ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { getAssurance, requireOrg } from "@/lib/auth"
import { integrationStatuses, type IntegrationState } from "@/lib/integrations"
import { getMyProfile } from "@/lib/profile"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Visão geral" }

const STATE_BADGE: Record<IntegrationState, { tone: "success" | "warning" | "neutral"; label: string; icon: React.ReactNode }> = {
  configured: { tone: "success", label: "Configurado", icon: <CheckCircle2 aria-hidden /> },
  not_configured: { tone: "warning", label: "Não configurado", icon: <CircleSlash aria-hidden /> },
  planned: { tone: "neutral", label: "Planejado", icon: <CircleDashed aria-hidden /> },
}

export default async function OrgOverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const supabase = await createClient()
  const isAdmin = ctx.role === "admin"

  const [members, invitations, profile, aal, factors] = await Promise.all([
    supabase.from("organization_members").select("user_id", { count: "exact", head: true }).eq("organization_id", ctx.org.id),
    isAdmin
      ? supabase
          .from("organization_invitations")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", ctx.org.id)
          .is("accepted_at", null)
          .is("revoked_at", null)
          .gt("expires_at", new Date().toISOString())
      : Promise.resolve({ count: null }),
    getMyProfile(),
    getAssurance(),
    supabase.auth.mfa.listFactors(),
  ])
  const hasMfa = (factors.data?.totp ?? []).some((f) => f.status === "verified")
  const firstName = profile?.full_name?.split(" ")[0]

  return (
    <div className="grid gap-8">
      <PageHeader
        title={firstName ? `Olá, ${firstName}` : "Visão geral"}
        description={`${ctx.org.name} · você atua como ${ROLE_LABELS[ctx.role]}.`}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Membros</CardDescription>
            <CardTitle className="text-3xl tabular-nums">{members.count ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            <Link href={`/o/${ctx.org.slug}/settings/members`} className="text-sm text-primary-text hover:underline">
              Ver equipe
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Convites pendentes</CardDescription>
            <CardTitle className="text-3xl tabular-nums">{isAdmin ? (invitations.count ?? 0) : "—"}</CardTitle>
          </CardHeader>
          <CardContent className="pt-3 text-sm text-muted-foreground">
            {isAdmin ? "Expiram em 7 dias." : "Visível para administradores."}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Sua segurança</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              {hasMfa ? (
                <>
                  <ShieldCheck aria-hidden className="size-5 text-success" /> MFA ativo
                </>
              ) : (
                <>
                  <ShieldAlert aria-hidden className="size-5 text-warning" /> MFA desativado
                </>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            {hasMfa ? (
              <p className="text-sm text-muted-foreground">Sessão atual: {aal.current === "aal2" ? "verificada" : "não verificada"}.</p>
            ) : (
              <Button asChild size="sm" variant="secondary">
                <Link href="/account/security">Ativar MFA</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Integrações da plataforma</CardTitle>
          <CardDescription>Estado real da configuração do ambiente. Recursos dependentes ficam indisponíveis até a configuração.</CardDescription>
        </CardHeader>
        <CardContent className="p-0 pt-4">
          <ul className="divide-y divide-border border-t border-border">
            {integrationStatuses().map((integration) => {
              const badge = STATE_BADGE[integration.state]
              return (
                <li key={integration.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{integration.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{integration.purpose}</p>
                  </div>
                  <Badge tone={badge.tone}>
                    {badge.icon}
                    {integration.state === "planned" && integration.stage ? integration.stage : badge.label}
                  </Badge>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Suas permissões</CardTitle>
          <CardDescription>Definidas pelo papel {ROLE_LABELS[ctx.role]} e aplicadas no servidor e no banco de dados.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {permissionsFor(ctx.role).map((p) => (
            <Badge key={p} className="font-mono">
              {p}
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
