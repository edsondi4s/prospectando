import { AppShell } from "@/components/shell/app-shell"
import { NavLink } from "@/components/shell/nav-link"
import { getMyOrganizations, requireUser } from "@/lib/auth"
import { getMyProfile } from "@/lib/profile"
import { KeyRound, User } from "lucide-react"
import { AdminRoot } from "@/components/admin-root"

async function AccountShell({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/account/profile")
  const [organizations, profile] = await Promise.all([getMyOrganizations(), getMyProfile()])
  const current = organizations.find((o) => !o.requireMfa) ?? organizations[0] ?? null
  return (
    <AppShell
      current={current ? { slug: current.slug, name: current.name, role: current.role } : null}
      organizations={organizations.map((o) => ({ slug: o.slug, name: o.name, role: o.role }))}
      user={{ name: profile?.full_name ?? "", email: profile?.email ?? user.email ?? "" }}
    >
      <div className="mb-8 grid gap-4">
        <h1 className="font-display font-medium tracking-[-0.02em] text-[28px] leading-tight">Minha conta</h1>
        <nav aria-label="Conta" className="flex gap-1">
          <NavLink href="/account/profile" icon={<User />}>
            Perfil
          </NavLink>
          <NavLink href="/account/security" icon={<KeyRound />}>
            Segurança
          </NavLink>
        </nav>
      </div>
      {children}
    </AppShell>
  )
}

/** Painel: fontes, tema e provedores (fora do layout raiz; ver AdminRoot). */
export default function AccountLayout(props: { children: React.ReactNode }) {
  return (
    <AdminRoot>
      <AccountShell {...props} />
    </AdminRoot>
  )
}
