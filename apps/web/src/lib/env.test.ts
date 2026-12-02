import { describe, expect, it } from "vitest"
import { readPublicEnv, serverEnv } from "./env"

describe("readPublicEnv", () => {
  it("lista variáveis ausentes", () => {
    const status = readPublicEnv({ NEXT_PUBLIC_APP_URL: "http://localhost:3000" })
    expect(status.ok).toBe(false)
    if (!status.ok) {
      expect(status.missing).toEqual(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"])
    }
  })

  it("normaliza a URL da aplicação", () => {
    const status = readPublicEnv({
      NEXT_PUBLIC_APP_URL: "https://app.example.com/",
      NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_0123456789abcdef",
    })
    expect(status.ok && status.env.NEXT_PUBLIC_APP_URL).toBe("https://app.example.com")
  })
})

describe("serverEnv", () => {
  it("exige credenciais do provedor de e-mail", () => {
    expect(() => serverEnv({ EMAIL_PROVIDER: "resend" })).toThrow(/RESEND_API_KEY/)
  })
  it("trata strings vazias como ausentes", () => {
    expect(serverEnv({ REDIS_URL: "", EMAIL_PROVIDER: "" }).REDIS_URL).toBeUndefined()
  })
})
