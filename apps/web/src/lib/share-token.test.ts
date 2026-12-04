import { randomBytes } from "node:crypto"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const { decryptShareToken, encryptShareToken, shareKey } = await import("./share-token")

const key = randomBytes(32)
const token = "a".repeat(32) + "0123456789abcdef".repeat(2)
const link = "0b9c2c51-4a0e-4b7a-9d55-2f1b6c1e7a10"

describe("token cifrado do link", () => {
  it("cifra e decifra; o formato bate com a checagem do banco", () => {
    const c = encryptShareToken(token, link, key)
    expect(c).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{100,200}$/)
    expect(decryptShareToken(c, link, key)).toBe(token)
    expect(encryptShareToken(token, link, key)).not.toBe(c)
  })

  it("não serve em outro link, com outra chave nem adulterado", () => {
    const c = encryptShareToken(token, link, key)
    expect(decryptShareToken(c, "1b9c2c51-4a0e-4b7a-9d55-2f1b6c1e7a10", key)).toBeNull()
    expect(decryptShareToken(c, link, randomBytes(32))).toBeNull()
    const tampered = `${c.slice(0, -2)}${c.endsWith("AA") ? "BB" : "AA"}`
    expect(decryptShareToken(tampered, link, key)).toBeNull()
    expect(decryptShareToken("v2.x.y", link, key)).toBeNull()
  })

  it("chave precisa ter 32 bytes em base64", () => {
    expect(shareKey(undefined)).toBeNull()
    expect(shareKey(Buffer.from("curta").toString("base64"))).toBeNull()
    expect(shareKey(key.toString("base64"))?.length).toBe(32)
    expect(() => encryptShareToken("nao-hex", link, key)).toThrow()
  })
})
