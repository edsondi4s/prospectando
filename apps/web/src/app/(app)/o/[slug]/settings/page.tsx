import { can } from "@leadstudio/security"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { getAssurance, requireOrg } from "@/lib/auth"
import { getStages } from "@/lib/leads"
import { DeleteOrganization, LeaveOrganization } from "./danger-zone"
import { GeneralSettingsForm } from "./general-form"
import { StagesForm } from "./stages-form"

export const metadata: Metadata = { title: "Configurações" }

export default async function OrgSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const canManage = can(ctx.role, "org.manage")
  const [aal, stages] = await Promise.all([getAssurance(), canManage ? getStages(ctx.org.id) : Promise.resolve([])])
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
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Estágios do pipeline</CardTitle>
            <CardDescription>
              Renomeie os estágios para o vocabulário da sua equipe. A ordem e o significado (usado nas métricas) são fixos.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <StagesForm orgId={ctx.org.id} stages={stages.map((s) => ({ id: s.id, name: s.name }))} />
          </CardContent>
        </Card>
      ) : null}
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
