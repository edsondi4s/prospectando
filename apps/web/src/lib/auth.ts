import "server-only"

import { can, isOrgRole, safeRedirectPath, type OrgRole, type Permission } from "@leadstudio/security"
import { notFound, redirect } from "next/navigation"
import { cache } from "react"
import { createClient } from "./supabase/server"

/** Usuário autenticado validado no servidor de Auth (não apenas o cookie). */
export const getCurrentUser = cache(async () => {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null
  return data.user
})

export async function requireUser(next?: string) {
  const user = await getCurrentUser()
  if (!user) redirect(`/login${next ? `?next=${encodeURIComponent(safeRedirectPath(next))}` : ""}`)
  return user
}

export const getAssurance = cache(async () => {
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  return {
    current: data?.currentLevel ?? "aal1",
    next: data?.nextLevel ?? "aal1",
  }
})

export interface MembershipSummary {
  id: string
  name: string
  slug: string
  role: OrgRole
  requireMfa: boolean
}

export const getMyOrganizations = cache(async (): Promise<MembershipSummary[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("my_organizations")
  if (error) throw new Error(`Falha ao carregar organizações: ${error.message}`)
  return (data ?? []).flatMap((o) =>
    isOrgRole(o.role) ? [{ id: o.id, name: o.name, slug: o.slug, role: o.role, requireMfa: o.require_mfa }] : [],
  )
})

export interface OrgContext {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>
  org: MembershipSummary
  role: OrgRole
  organizations: MembershipSummary[]
}

/**
 * Resolve e autoriza o contexto de organização a partir do slug da URL.
 * - Não membro → 404 (não revela a existência da organização).
 * - Organização exige MFA e sessão em AAL1 → verificação/cadastro de MFA.
 * - Permissão ausente → 404.
 * O banco reaplica as mesmas regras via RLS.
 */
export const requireOrg = cache(async (slug: string, permission?: Permission): Promise<OrgContext> => {
  const user = await requireUser(`/o/${slug}`)
  const organizations = await getMyOrganizations()
  const org = organizations.find((o) => o.slug === slug.toLowerCase())
  if (!org) notFound()

  if (org.requireMfa) {
    const aal = await getAssurance()
    if (aal.current !== "aal2") {
      redirect(aal.next === "aal2" ? `/mfa?next=/o/${org.slug}` : `/account/security?mfa=required&org=${org.slug}`)
    }
  }

  if (permission && !can(org.role, permission)) notFound()
  return { user, org, role: org.role, organizations }
})

/** Para Server Actions: retorna null em vez de redirecionar. */
export async function authorizeOrgAction(orgId: string, permission: Permission) {
  const user = await getCurrentUser()
  if (!user) return null
  const organizations = await getMyOrganizations()
  const org = organizations.find((o) => o.id === orgId)
  if (!org || !can(org.role, permission)) return null
  if (org.requireMfa && (await getAssurance()).current !== "aal2") return null
  return { user, org }
}
