import { NextResponse, type NextRequest } from "next/server"
import { logger } from "@/lib/logger"
import { anonClient } from "@/lib/public-site"
import { classifyHost, normalizeHost, readHostConfig } from "@/lib/site-host"

export const dynamic = "force-dynamic"

/**
 * Consulta do TLS sob demanda (ex.: Caddy `on_demand_tls { ask … }`): só
 * libera certificado para subdomínios válidos dos sites e para domínios
 * personalizados verificados de sites publicados. Ver docs/DEPLOY.md.
 */
export async function GET(request: NextRequest) {
  const host = normalizeHost(request.nextUrl.searchParams.get("domain"))
  if (!host) return new NextResponse(null, { status: 400 })
  const config = readHostConfig()
  const site = classifyHost(host, config)
  if (site.kind === "slug") return new NextResponse(null, { status: 200 })
  if (site.kind !== "domain") return new NextResponse(null, { status: 404 })
  const { data, error } = await anonClient().rpc("domain_is_served", { p_host: host })
  if (error) {
    logger.error({ err: error }, "falha ao consultar domínio para TLS")
    return new NextResponse(null, { status: 503 })
  }
  return new NextResponse(null, { status: data ? 200 : 404 })
}
