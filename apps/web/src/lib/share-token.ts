import "server-only"

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

/**
 * Cifra o token do link de compartilhamento para a organização poder copiar
 * o link de novo. AES-256-GCM com a chave SHARE_LINK_KEY (32 bytes em
 * base64, só no servidor) e o id do link como dado associado: o texto cifrado
 * de um link não serve em outro. Formato: v1.<iv>.<cifrado+tag> (base64url).
 */

const TOKEN = /^[0-9a-f]{64}$/

export function shareKey(raw: string | undefined): Buffer | null {
  if (!raw) return null
  const key = Buffer.from(raw, "base64")
  return key.length === 32 ? key : null
}

export function encryptShareToken(token: string, linkId: string, key: Buffer): string {
  if (!TOKEN.test(token)) throw new Error("token inválido")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.from(linkId))
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()])
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}`
}

/** Token em claro, ou null se o texto não confere (chave trocada, outro link, adulterado). */
export function decryptShareToken(ciphertext: string, linkId: string, key: Buffer): string | null {
  const [version, ivPart, bodyPart] = ciphertext.split(".")
  if (version !== "v1" || !ivPart || !bodyPart) return null
  try {
    const iv = Buffer.from(ivPart, "base64url")
    const body = Buffer.from(bodyPart, "base64url")
    if (iv.length !== 12 || body.length <= 16) return null
    const decipher = createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAAD(Buffer.from(linkId))
    decipher.setAuthTag(body.subarray(body.length - 16))
    const token = Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8")
    return TOKEN.test(token) ? token : null
  } catch {
    return null
  }
}
