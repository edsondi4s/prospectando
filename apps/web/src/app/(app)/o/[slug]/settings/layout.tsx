import { can } from "@leadstudio/security"
import { SettingsTabs } from "@/components/settings/settings-tabs"
import { requireOrg } from "@/lib/auth"
import { isLandingOrg } from "@/lib/landing"

/** Abas das configurações: o menu lateral mostra só "Configurações". */
export default async function SettingsLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const base = `/o/${ctx.org.slug}/settings`
  const tabs = [
    { href: base, label: "Geral", exact: true },
    { href: `${base}/members`, label: "Membros" },
    { href: `${base}/guidelines`, label: "Diretrizes de IA" },
    ...(can(ctx.role, "proposals.send") ? [{ href: `${base}/proposals`, label: "Modelos de proposta" }] : []),
    ...(can(ctx.role, "billing.read") ? [{ href: `${base}/billing`, label: "Pagamentos" }] : []),
    ...(can(ctx.role, "billing.read") ? [{ href: `${base}/intake`, label: "Formulário" }] : []),
    ...(can(ctx.role, "org.manage") && isLandingOrg(ctx.org.slug) ? [{ href: `${base}/landing`, label: "Landing page" }] : []),
    ...(can(ctx.role, "audit.read") ? [{ href: `${base}/audit`, label: "Auditoria" }] : []),
  ]
  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <SettingsTabs tabs={tabs} />
      {children}
    </div>
  )
}
