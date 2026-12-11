import { can } from "@leadstudio/security"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { getAssurance, requireOrg } from "@/lib/auth"
import { DeleteOrganization, LeaveOrganization } from "./danger-zone"
import { GeneralSettingsForm } from "./general-form"

export const metadata: Metadata = { title: "Configurações" }

export default async function OrgSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const canManage = can(ctx.role, "org.manage")
  const aal = await getAssurance()
  return (
    <div className="grid gap-8">
      <PageHeader title="Configurações" description="Dados gerais e políticas de segurança da organização." />
      <GeneralSettingsForm
        orgId={ctx.org.id}
        slug={ctx.org.slug}
        name={ctx.org.name}
        requireMfa={ctx.org.requireMfa}
        canManage={canManage}
        sessionIsAal2={aal.current === "aal2"}
      />
      <Card className="border-danger/30">
        <CardHeader>
          <CardTitle>Zona de risco</CardTitle>
          <CardDescription>Ações irreversíveis.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <LeaveOrganization orgId={ctx.org.id} userId={ctx.user.id} />
          {canManage ? <DeleteOrganization orgId={ctx.org.id} slug={ctx.org.slug} /> : null}
        </CardContent>
      </Card>
    </div>
  )
}
