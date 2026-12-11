import { can } from "@leadstudio/security"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { PlansCard, StripeConnectCard } from "@/components/billing/billing-settings"
import { requireOrg } from "@/lib/auth"
import { billingConfigured } from "@/lib/billing/stripe"
import { createClient } from "@/lib/supabase/server"
import { refreshStripeAccount } from "@/server/billing-actions"

export const metadata: Metadata = { title: "Pagamentos" }

export default async function BillingSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ stripe?: string }>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "billing.read")
  const { stripe } = await searchParams
  // Voltando do cadastro no Stripe: atualiza a situação da conta na hora.
  if (stripe === "return" || stripe === "refresh") await refreshStripeAccount(ctx.org.id)
  else await refreshStripeAccount(ctx.org.id, { onlyIfPending: true })

  const supabase = await createClient()
  const [{ data: account }, { data: plans }] = await Promise.all([
    supabase.from("billing_accounts").select("*").eq("organization_id", ctx.org.id).maybeSingle(),
    supabase.from("billing_plans").select("*").eq("organization_id", ctx.org.id).order("active", { ascending: false }).order("amount_cents"),
  ])
  const configured = billingConfigured()
  const canManage = can(ctx.role, "billing.manage")

  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader title="Pagamentos" description="Receba as assinaturas dos sites dos seus clientes pelo Stripe." />
      <StripeConnectCard
        orgId={ctx.org.id}
        canManage={canManage}
        configured={configured.stripe && configured.admin}
        missing={[!configured.stripe && "STRIPE_SECRET_KEY", !configured.admin && "SUPABASE_SECRET_KEY"].filter((v): v is string => Boolean(v))}
        account={{
          connected: Boolean(account?.stripe_account_id),
          chargesEnabled: account?.charges_enabled ?? false,
          payoutsEnabled: account?.payouts_enabled ?? false,
          detailsSubmitted: account?.details_submitted ?? false,
          graceDays: account?.grace_days ?? 7,
        }}
      />
      <PlansCard
        orgId={ctx.org.id}
        canManage={canManage}
        plans={(plans ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          amountCents: p.amount_cents,
          setupFeeCents: p.setup_fee_cents,
          interval: p.billing_interval,
          active: p.active,
          trialDays: p.trial_days,
        }))}
      />
    </div>
  )
}
