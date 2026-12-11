import { can, isOrgRole, ROLE_LABELS } from "@leadstudio/security"
import { Avatar } from "@leadstudio/ui/avatar"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { MailPlus } from "lucide-react"
import type { Metadata } from "next"
import { requireOrg } from "@/lib/auth"
import { isEmailConfigured } from "@/lib/email"
import { createClient } from "@/lib/supabase/server"
import { InviteMemberDialog } from "./invite-dialog"
import { MemberActions, RevokeInvitationButton } from "./member-actions"

export const metadata: Metadata = { title: "Membros" }

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" })

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const canManage = can(ctx.role, "members.manage")
  const supabase = await createClient()

  const [{ data: members, error }, invitations] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id, role, created_at, profile:profiles!organization_members_user_id_profiles_fkey(full_name, email)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: true }),
    canManage
      ? supabase
          .from("organization_invitations")
          .select("id, email, role, expires_at, created_at")
          .eq("organization_id", ctx.org.id)
          .is("accepted_at", null)
          .is("revoked_at", null)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; email: string; role: string; expires_at: string; created_at: string }[] }),
  ])
  if (error) throw new Error("Falha ao carregar membros")
  const adminCount = (members ?? []).filter((m) => m.role === "admin").length

  return (
    <div className="grid gap-8 [&>*]:min-w-0">
      <PageHeader
        title="Membros"
        description="Pessoas com acesso à organização e seus papéis."
        actions={canManage ? <InviteMemberDialog orgId={ctx.org.id} emailConfigured={isEmailConfigured()} /> : null}
      />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pessoa</TableHead>
              <TableHead>Papel</TableHead>
              <TableHead className="hidden sm:table-cell">Desde</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Ações</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(members ?? []).map((m) => {
              const name = m.profile?.full_name || m.profile?.email || "—"
              const isSelf = m.user_id === ctx.user.id
              return (
                <TableRow key={m.user_id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar name={name} />
                      <div className="grid min-w-0">
                        <span className="truncate font-medium">
                          {name} {isSelf ? <span className="text-muted-foreground">(você)</span> : null}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">{m.profile?.email}</span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge tone={m.role === "admin" ? "primary" : "neutral"}>{isOrgRole(m.role) ? ROLE_LABELS[m.role] : m.role}</Badge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{dateFormat.format(new Date(m.created_at))}</TableCell>
                  <TableCell>
                    {canManage && isOrgRole(m.role) && !isSelf ? (
                      <MemberActions
                        orgId={ctx.org.id}
                        userId={m.user_id}
                        name={name}
                        role={m.role}
                        isLastAdmin={m.role === "admin" && adminCount <= 1}
                      />
                    ) : null}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Convites pendentes</CardTitle>
            <CardDescription>Convites expiram em 7 dias e só podem ser aceitos pelo e-mail convidado.</CardDescription>
          </CardHeader>
          <CardContent className="p-0 pt-4">
            {invitations.data && invitations.data.length > 0 ? (
              <ul className="divide-y divide-border border-t border-border">
                {invitations.data.map((inv) => {
                  const expired = new Date(inv.expires_at) <= new Date()
                  return (
                    <li key={inv.id} className="flex items-center justify-between gap-4 px-5 py-3">
                      <div className="grid min-w-0">
                        <span className="truncate text-sm font-medium">{inv.email}</span>
                        <span className="text-xs text-muted-foreground">
                          {isOrgRole(inv.role) ? ROLE_LABELS[inv.role] : inv.role} ·{" "}
                          {expired ? "expirado" : `expira em ${dateFormat.format(new Date(inv.expires_at))}`}
                        </span>
                      </div>
                      <RevokeInvitationButton orgId={ctx.org.id} invitationId={inv.id} />
                    </li>
                  )
                })}
              </ul>
            ) : (
              <EmptyState icon={<MailPlus />} title="Nenhum convite pendente" className="border-t border-border py-8" />
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
