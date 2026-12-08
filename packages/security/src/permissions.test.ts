import { describe, expect, it } from "vitest"
import { can, PERMISSIONS, permissionsFor } from "./permissions"
import { ORG_ROLES } from "./roles"

describe("RBAC", () => {
  it("nega tudo sem papel", () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
      expect(can(null, p)).toBe(false)
      expect(can(undefined, p)).toBe(false)
    }
  })

  it("admin possui todas as permissões", () => {
    expect(permissionsFor("admin")).toHaveLength(Object.keys(PERMISSIONS).length)
  })

  it.each([
    ["sales", "prototypes.publish", false],
    ["sales", "leads.write", true],
    ["sales", "members.manage", false],
    ["developer", "leads.write", false],
    ["developer", "domains.manage", true],
    ["developer", "scripts.approve", false],
    ["manager", "domains.manage", false],
    ["manager", "leads.assign", true],
    ["manager", "audit.read", false],
    ["sales", "proposals.send", true],
    ["sales", "proposals.templates", false],
    ["sales", "billing.read", false],
    ["manager", "billing.read", true],
    ["manager", "billing.manage", false],
    ["developer", "proposals.send", false],
  ] as const)("%s → %s = %s", (role, permission, expected) => {
    expect(can(role, permission)).toBe(expected)
  })

  it("toda permissão referencia apenas papéis válidos", () => {
    for (const roles of Object.values(PERMISSIONS)) {
      for (const role of roles) expect(ORG_ROLES).toContain(role)
    }
  })
})
