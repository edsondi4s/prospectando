import { describe, expect, it } from "vitest"
import { createOrgSchema, newPasswordSchema, passwordSchema, signUpSchema, slugify } from "./validation"

describe("validation", () => {
  it("política de senha", () => {
    expect(passwordSchema.safeParse("curta").success).toBe(false)
    expect(passwordSchema.safeParse("semnumerosaquiA").success).toBe(false)
    expect(passwordSchema.safeParse("SenhaForte2026").success).toBe(true)
  })
  it("confirmação de senha", () => {
    expect(newPasswordSchema.safeParse({ password: "SenhaForte2026", confirm: "x" }).success).toBe(false)
  })
  it("normaliza e-mail e exige termos", () => {
    const r = signUpSchema.safeParse({ fullName: "Ana", email: " Ana@X.COM ", password: "SenhaForte2026", acceptTerms: true })
    expect(r.success && r.data.email).toBe("ana@x.com")
    expect(signUpSchema.safeParse({ fullName: "Ana", email: "a@x.com", password: "SenhaForte2026", acceptTerms: false }).success).toBe(false)
  })
  it("slug", () => {
    expect(slugify("Agência São João  Ltda.")).toBe("agencia-sao-joao-ltda")
    expect(createOrgSchema.safeParse({ name: "Org", slug: "-ruim" }).success).toBe(false)
    expect(createOrgSchema.safeParse({ name: "Org", slug: "boa-org" }).success).toBe(true)
  })
})
