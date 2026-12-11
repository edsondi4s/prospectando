import "server-only"

import { promises as dns } from "node:dns"
import { serverEnv } from "./env"
import { createAdminClient } from "./supabase/admin"
import { vercelDomainsEnabled, vercelDomainStatus } from "./vercel-domains"

/**
 * Verificação imediata do domínio pelo próprio painel (mesma regra do worker,
 * apps/worker/src/domains.ts): o "Verificar agora" não depende do worker estar
 * no ar. Só é chamada depois que a RPC do usuário autorizou o pedido.
 */

const TXT_PREFIX = "_leadstudio"
const TXT_VALUE_PREFIX = "leadstudio-verify="

export interface DnsLookup {
  txt(name: string): Promise<string[][]>
  cname(name: string): Promise<string[]>
  a(name: string): Promise<string[]>
}

const systemDns: DnsLookup = {
  txt: (name) => dns.resolveTxt(name),
  cname: (name) => dns.resolveCname(name),
  a: (name) => dns.resolve4(name),
}

export type DomainCheck = { ok: true } | { ok: false; transient: boolean; error: string }

const TRANSIENT = new Set(["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", "EREFUSED", "ECANCELLED", "EAI_AGAIN"])
const code = (err: unknown) => (err as { code?: string })?.code ?? ""
const norm = (h: string) => h.toLowerCase().replace(/\.$/, "")

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (["ENODATA", "ENOTFOUND", "NXDOMAIN"].includes(code(err))) return fallback
    throw err
  }
}

export async function checkDomainDns(
  hostname: string,
  token: string,
  target: { cname?: string | undefined; ips?: string[] | undefined },
  lookup: DnsLookup = systemDns,
): Promise<DomainCheck> {
  try {
    const records = await safe(() => lookup.txt(`${TXT_PREFIX}.${hostname}`), [] as string[][])
    if (!records.some((chunks) => chunks.join("").trim() === `${TXT_VALUE_PREFIX}${token}`)) {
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
    const expected = [target.cname ? `CNAME ${target.cname}` : null, target.ips?.length ? `A ${target.ips.join(", ")}` : null]
      .filter(Boolean)
      .join(" ou ")
    return { ok: false, transient: false, error: `O domínio ainda não aponta para os sites (${expected}).` }
  } catch (err) {
    return { ok: false, transient: TRANSIENT.has(code(err)), error: "Falha temporária ao consultar o DNS." }
  }
}

/** Consulta o DNS agora e grava o resultado. `null` = sem chave de serviço (fica para o worker). */
export async function verifyDomainNow(domainId: string): Promise<DomainCheck | null> {
  const admin = createAdminClient()
  if (!admin) return null
  const { data: row, error } = await admin
    .from("prototype_domains")
    .select("hostname, verification_token, status")
    .eq("id", domainId)
    .maybeSingle()
  if (error || !row) return null
  const env = serverEnv()
  const viaVercel = vercelDomainsEnabled()
  // Com a Vercel ligada, o apontamento é conferido por ela (o CNAME recomendado
  // pode ser específico do projeto); aqui fica só a prova de posse (TXT).
  let result = await checkDomainDns(
    row.hostname,
    row.verification_token,
    viaVercel ? {} : { cname: env.SITES_CNAME_TARGET, ips: env.SITES_A_RECORDS?.split(",").map((ip) => ip.trim()).filter(Boolean) },
  )
  if (result.ok && viaVercel) {
    const vercel = await vercelDomainStatus(row.hostname)
    if (vercel && !vercel.ok) result = { ok: false, transient: false, error: vercel.error }
  }
  // Falha temporária não derruba um domínio que já estava no ar.
  if (!result.ok && result.transient && row.status === "active") return result
  const { error: rpcError } = await admin.rpc("set_domain_check_result", {
    p_domain: domainId,
    p_ok: result.ok,
    p_error: result.ok ? undefined : result.error,
  })
  if (rpcError) return null
  return result
}
