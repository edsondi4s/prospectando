import { describe, expect, it } from "vitest"
import { allowsPendingMfa, isAuthPage, isIndexable, isProtectedPath } from "./routes"

describe("routes", () => {
  it("classifica rotas protegidas sem falsos positivos por prefixo", () => {
    expect(isProtectedPath("/o/acme/settings")).toBe(true)
    expect(isProtectedPath("/account")).toBe(true)
    expect(isProtectedPath("/options")).toBe(false)
    expect(isProtectedPath("/")).toBe(false)
  })
  it("apenas a landing é indexável", () => {
    expect(isIndexable("/")).toBe(true)
    expect(isIndexable("/login")).toBe(false)
    expect(isIndexable("/o/acme")).toBe(false)
  })
  it("páginas de autenticação", () => {
    expect(isAuthPage("/login")).toBe(true)
    expect(isAuthPage("/mfa")).toBe(false)
    expect(allowsPendingMfa("/mfa")).toBe(true)
  })
})
