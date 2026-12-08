import "server-only"
import { headers } from "next/headers"
import { publicEnv } from "@/lib/env"

const HOST = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/i

/**
 * Endereço do painel como o usuário o está acessando (ex.: prospectando-dev),
 * para links de prévia não caírem em outro domínio do mesmo projeto Vercel.
 * Sem cabeçalho válido, usa NEXT_PUBLIC_APP_URL.
 */
export async function appOrigin(): Promise<string> {
  const h = await headers()
  const host = (h.get("x-forwarded-host") ?? h.get("host"))?.split(",")[0]?.trim()
  if (host && HOST.test(host)) {
    const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() === "http" ? "http" : "https"
    return `${proto}://${host.toLowerCase()}`
  }
  return publicEnv().NEXT_PUBLIC_APP_URL
}
