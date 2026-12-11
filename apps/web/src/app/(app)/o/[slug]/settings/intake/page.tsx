import { can } from "@leadstudio/security"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { IntakeFormCard } from "@/components/settings/intake-form-card"
import { requireOrg } from "@/lib/auth"
import { appOrigin } from "@/lib/request-origin"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Formulário" }

export default async function IntakeSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "billing.read")
  const supabase = await createClient()
  const [{ data: form }, { data: plans }, { data: account }] = await Promise.all([
    supabase.from("intake_forms").select("*").eq("organization_id", ctx.org.id).maybeSingle(),
    supabase.from("billing_plans").select("id, name, amount_cents, billing_interval, trial_days").eq("organization_id", ctx.org.id).eq("active", true).order("amount_cents"),
    supabase.from("billing_accounts").select("charges_enabled").eq("organization_id", ctx.org.id).maybeSingle(),
  ])
  const url = `${await appOrigin()}/comecar/${ctx.org.slug}`
  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader
        title="Formulário “Crie seu site”"
        description="Um link para enviar a clientes: eles respondem algumas perguntas, veem o site pronto e começam o teste grátis. Cada envio vira um lead com origem “Formulário”."
      />
      <IntakeFormCard
        orgId={ctx.org.id}
        canManage={can(ctx.role, "billing.read")}
        url={url}
        chargesEnabled={account?.charges_enabled ?? false}
        initial={{ enabled: form?.enabled ?? false, planId: form?.plan_id ?? null, headline: form?.headline ?? "", intro: form?.intro ?? "" }}
        plans={(plans ?? []).map((p) => ({ id: p.id, name: p.name, amountCents: p.amount_cents, interval: p.billing_interval, trialDays: p.trial_days }))}
      />
    </div>
  )
}
