import { promises as dns } from "node:dns"
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

/**
 * Verificação dos domínios personalizados (feita aqui porque só o worker tem a
 * chave de serviço que grava o resultado). O dono prova o controle com um TXT
 * `_leadstudio.<domínio>` = `leadstudio-verify=<token>`; se o destino dos
 * sites estiver configurado, o domínio também precisa apontar para ele.
 */

export const TXT_PREFIX = "_leadstudio"
export const TXT_VALUE_PREFIX = "leadstudio-verify="

export interface DnsLookup {
  txt(name: string): Promise<string[][]>
  cname(name: string): Promise<string[]>
  a(name: string): Promise<string[]>
}

export const systemDns: DnsLookup = {
  txt: (name) => dns.resolveTxt(name),
  cname: (name) => dns.resolveCname(name),
  a: (name) => dns.resolve4(name),
}

export interface RoutingTarget {
  /** Host para onde o CNAME deve apontar (ex.: sites.seudominio.com.br). */
  cname?: string | undefined
  /** IPs aceitos em registros A (domínio raiz, sem CNAME). */
  ips?: string[] | undefined
}

export type DomainCheck = { ok: true } | { ok: false; transient: boolean; error: string }

const TRANSIENT = new Set(["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", "EREFUSED", "ECANCELLED", "EAI_AGAIN"])
const isTransient = (err: unknown) => TRANSIENT.has((err as { code?: string })?.code ?? "")
const missing = (err: unknown) => ["ENODATA", "ENOTFOUND", "NXDOMAIN"].includes((err as { code?: string })?.code ?? "")

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (missing(err)) return fallback
    throw err
  }
}

const norm = (h: string) => h.toLowerCase().replace(/\.$/, "")

export async function checkDomain(hostname: string, token: string, target: RoutingTarget, lookup: DnsLookup = systemDns): Promise<DomainCheck> {
  try {
    const records = await safe(() => lookup.txt(`${TXT_PREFIX}.${hostname}`), [] as string[][])
    const proven = records.some((chunks) => chunks.join("").trim() === `${TXT_VALUE_PREFIX}${token}`)
    if (!proven) {
      return { ok: false, transient: false, error: `Registro TXT ${TXT_PREFIX}.${hostname} não encontrado ou com valor diferente.` }
    }
    if (!target.cname && !target.ips?.length) return { ok: true }

    const cnames = (await safe(() => lookup.cname(hostname), [] as string[])).map(norm)
    if (target.cname && cnames.includes(norm(target.cname))) return { ok: true }
    const ips = await safe(() => lookup.a(hostname), [] as string[])
    const accepted = new Set(target.ips ?? [])
    const cnameTarget = target.cname
    if (cnameTarget && accepted.size === 0) {
      for (const ip of await safe(() => lookup.a(cnameTarget), [] as string[])) accepted.add(ip)
    }
    if (ips.some((ip) => accepted.has(ip))) return { ok: true }
    const expected = [target.cname ? `CNAME ${target.cname}` : null, target.ips?.length ? `A ${target.ips.join(", ")}` : null].filter(Boolean).join(" ou ")
    return { ok: false, transient: false, error: `O domínio ainda não aponta para os sites (${expected}).` }
  } catch (err) {
    return { ok: false, transient: isTransient(err), error: "Falha temporária ao consultar o DNS." }
  }
}

const rowSchema = z.object({ id: z.uuid(), hostname: z.string(), verification_token: z.string(), status: z.string() })

/**
 * Um ciclo: domínios pedidos agora ("verifying"), pendentes/falhos recentes a
 * cada 10 min e ativos uma vez por dia. Falha temporária de DNS não derruba
 * um domínio ativo.
 */
export async function runDomainChecks(
  supabase: SupabaseClient,
  target: RoutingTarget,
  log: (msg: string, extra?: Record<string, unknown>) => void,
  lookup: DnsLookup = systemDns,
  now = new Date(),
): Promise<number> {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()
  const { data, error } = await supabase
    .from("prototype_domains")
    .select("id, hostname, verification_token, status")
    .or(
      [
        "status.eq.verifying",
        `and(status.in.(pending,failed),created_at.gt.${ago(7 * 86_400_000)},or(last_checked_at.is.null,last_checked_at.lt.${ago(10 * 60_000)}))`,
        `and(status.eq.active,last_checked_at.lt.${ago(86_400_000)})`,
      ].join(","),
    )
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(20)
  if (error) throw new Error(`prototype_domains: ${error.message}`)
  let checked = 0
  for (const raw of data ?? []) {
    const row = rowSchema.parse(raw)
    const result = await checkDomain(row.hostname, row.verification_token, target, lookup)
    if (!result.ok && result.transient && row.status === "active") continue
    const { data: status, error: rpcError } = await supabase.rpc("set_domain_check_result", {
      p_domain: row.id,
      p_ok: result.ok,
      p_error: result.ok ? null : result.error,
    })
    if (rpcError) throw new Error(`set_domain_check_result: ${rpcError.message}`)
    if (status !== row.status) log("domínio verificado", { hostname: row.hostname, status })
    checked++
  }
  return checked
}
