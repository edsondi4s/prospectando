import { AppShell } from "@/components/shell/app-shell"
import { requireOrg } from "@/lib/auth"
import { getMyProfile } from "@/lib/profile"

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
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
