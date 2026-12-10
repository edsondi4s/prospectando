import { type OrgRole } from "./roles"

/**
 * Matriz RBAC — fonte única no servidor (ver docs/SECURITY.md §1).
 * As políticas RLS no banco aplicam as mesmas regras como segunda barreira;
 * `permissions.test.ts` garante que esta matriz não diverge da documentação.
 */
export const PERMISSIONS = {
  "org.manage": ["admin"],
  "org.security": ["admin"],
  "org.integrations": ["admin"],
  "members.manage": ["admin"],
  "audit.read": ["admin"],
  "dashboard.read": ["admin", "manager", "developer", "sales"],
  "prospecting.run": ["admin", "manager", "sales"],
  "leads.read": ["admin", "manager", "developer", "sales"],
  "leads.write": ["admin", "manager", "sales"],
  "leads.delete": ["admin", "manager"],
  "leads.assign": ["admin", "manager"],
  "generation.request": ["admin", "manager", "developer", "sales"],
  "guidelines.manage": ["admin", "manager"],
  "prototypes.edit": ["admin", "manager", "developer"],
  "prototypes.delete": ["admin", "manager"],
  "prototypes.publish": ["admin", "manager", "developer"],
  "domains.manage": ["admin", "developer"],
  "scripts.manage": ["admin", "developer"],
  "scripts.approve": ["admin"],
  "integrations.site": ["admin", "manager", "developer"],
  "proposals.send": ["admin", "manager", "sales"],
  "proposals.templates": ["admin", "manager"],
  "clients.manage": ["admin", "manager"],
  "billing.read": ["admin", "manager"],
  "billing.manage": ["admin"],
} as const satisfies Record<string, readonly OrgRole[]>

export type Permission = keyof typeof PERMISSIONS

export function can(role: OrgRole | null | undefined, permission: Permission): boolean {
  if (!role) return false
  return (PERMISSIONS[permission] as readonly OrgRole[]).includes(role)
}

export function permissionsFor(role: OrgRole): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p))
}
