/** Papéis de uma organização. Deve espelhar o enum `public.org_role` no banco. */
export const ORG_ROLES = ["admin", "manager", "developer", "sales"] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export const ROLE_LABELS: Record<OrgRole, string> = {
  admin: "Administrador",
  manager: "Gestor",
  developer: "Desenvolvedor",
  sales: "Comercial",
}

export const ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  admin: "Acesso total, incluindo membros, segurança, integrações e auditoria.",
  manager: "Gerencia leads, pipeline, equipe comercial e publicações.",
  developer: "Edita e publica protótipos, domínios, SEO e scripts.",
  sales: "Prospecta, gerencia leads e acompanha o pipeline.",
}

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value)
}
