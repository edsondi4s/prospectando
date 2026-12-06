import { AppShell } from "@/components/shell/app-shell"
import { requireOrg } from "@/lib/auth"
import { getMyProfile } from "@/lib/profile"
import { AdminRoot } from "@/components/admin-root"

async function OrgShell({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const profile = await getMyProfile()
  return (
    <AppShell
      current={{ slug: ctx.org.slug, name: ctx.org.name, role: ctx.role }}
      organizations={ctx.organizations.map((o) => ({ slug: o.slug, name: o.name, role: o.role }))}
      user={{ name: profile?.full_name ?? "", email: profile?.email ?? ctx.user.email ?? "" }}
    >
      {children}
    </AppShell>
  )
}

/** Painel: fontes, tema e provedores (fora do layout raiz; ver AdminRoot). */
export default function OrgLayout(props: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  return (
    <AdminRoot>
      <OrgShell {...props} />
    </AdminRoot>
  )
}
