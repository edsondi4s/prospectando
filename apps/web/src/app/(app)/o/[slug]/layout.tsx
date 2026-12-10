import { AppShell } from "@/components/shell/app-shell"
import { requireOrg } from "@/lib/auth"
import { getMyProfile } from "@/lib/profile"
import { libraryCounts } from "@/lib/prototype-list"
import { createClient } from "@/lib/supabase/server"
import { AdminRoot } from "@/components/admin-root"

async function OrgShell({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const supabase = await createClient()
  const [profile, library] = await Promise.all([
    getMyProfile(),
    // Só o necessário para os contadores e nichos do menu (mesmo teto da listagem).
    supabase
      .from("prototypes")
      .select("published_version_id, lead:leads(niche, category)")
      .eq("organization_id", ctx.org.id)
      .is("deleted_at", null)
      .limit(1000),
  ])
  return (
    <AppShell
      current={{ slug: ctx.org.slug, name: ctx.org.name, role: ctx.role }}
      orgId={ctx.org.id}
      organizations={ctx.organizations.map((o) => ({ slug: o.slug, name: o.name, role: o.role }))}
      user={{ name: profile?.full_name ?? "", email: profile?.email ?? ctx.user.email ?? "" }}
      library={library.error ? null : libraryCounts(library.data)}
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
