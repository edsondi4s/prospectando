import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("./logger", () => ({ logger: { error: vi.fn() } }))

const { escapeHtml, invitationEmail } = await import("./email")

describe("email", () => {
  it("escapa HTML de dados controlados pelo usuário", () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;")
  })
  it("template de convite não injeta HTML", () => {
    const mail = invitationEmail({ orgName: "<b>Org</b>", roleLabel: "Gestor", link: "https://a.test/invite/x", inviter: "Ana" })
    expect(mail.html).not.toContain("<b>Org</b>")
    expect(mail.html).toContain("&lt;b&gt;Org&lt;/b&gt;")
  })
})
