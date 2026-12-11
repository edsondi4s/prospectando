import { headers } from "next/headers"
import { z } from "zod"
import { logger } from "@/lib/logger"
import { loadLandingSettings } from "@/lib/landing"
import { checkRateLimit } from "@/lib/rate-limit"
import { clientIp } from "@/lib/request"
import { createAdminClient } from "@/lib/supabase/admin"
import { geoFromHeaders, summarizeUserAgent } from "@/lib/user-agent"

/**
 * Coleta das métricas da landing page do LeadStudio ("/"). Mesmo formato dos
 * sites publicados: sem cookies, o banco transforma IP + navegador num
 * identificador diário irreversível e não grava nenhum dos dois.
 */
export const dynamic = "force-dynamic"

const MAX_BYTES = 16_000
const text = (max: number) => z.string().max(max).optional()
const eventSchema = z
  .object({
    k: z.enum(["pageview", "engagement", "click", "conversion"]),
    p: text(300),
    r: text(253),
    us: text(100),
    um: text(100),
    uc: text(100),
    vw: z.number().int().min(0).max(10_000).optional(),
    d: z.number().int().min(0).max(86_400_000).optional(),
    s: z.number().int().min(0).max(100).optional(),
    x: z.number().min(0).max(1).optional(),
    y: z.number().int().min(0).max(100_000).optional(),
    h: z.number().int().min(0).max(100_000).optional(),
    t: text(120),
    c: z.enum(["whatsapp", "phone", "email", "form", "cta", "map"]).optional(),
  })
  .strip()
const bodySchema = z.object({ s: z.string().max(64).optional(), e: z.array(z.unknown()).min(1).max(25) })

// POST não entra em cache; "no-store" aqui impediria o cache de voltar/avançar (bfcache) da página.
const noContent = () => new Response(null, { status: 204, headers: { "cache-control": "private, no-cache" } })

export async function POST(request: Request) {
  const h = await headers()
  // Só do próprio site (mesma origem): reduz envio forjado a partir de outras páginas.
  if (h.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 })
  const length = Number(h.get("content-length") ?? "0")
  if (length > MAX_BYTES) return new Response(null, { status: 413 })
  const ua = (h.get("user-agent") ?? "").slice(0, 400)
  const agent = summarizeUserAgent(ua)
  if (agent.bot) return noContent()
  if (!(await checkRateLimit("siteCollect"))) return new Response(null, { status: 429 })

  let raw: string
  try {
    raw = await request.text()
  } catch {
    return new Response(null, { status: 400 })
  }
  if (raw.length > MAX_BYTES) return new Response(null, { status: 413 })
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return new Response(null, { status: 400 })
  }
  const body = bodySchema.safeParse(json)
  if (!body.success) return new Response(null, { status: 400 })
  const events = body.data.e.flatMap((e) => {
    const parsed = eventSchema.safeParse(e)
    return parsed.success ? [parsed.data] : []
  })
  if (events.length === 0) return noContent()

  const admin = createAdminClient()
  if (!admin) return noContent()
  if (!(await loadLandingSettings()).analytics) return noContent()
  const geo = geoFromHeaders(h)
  const { error } = await admin.rpc("track_landing_events", {
    p_ip: clientIp(h) ?? "",
    p_ua: ua,
    p_ctx: { device: agent.device, browser: agent.browser, os: agent.os, ...geo },
    p_events: events,
  })
  if (error) logger.warn({ err: error }, "falha ao gravar métricas da landing")
  return noContent()
}
