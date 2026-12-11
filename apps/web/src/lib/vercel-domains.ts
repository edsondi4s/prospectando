import "server-only"

import { serverEnv } from "./env"
import { logger } from "./logger"

/**
 * Domínios personalizados no projeto da Vercel (API oficial, api.vercel.com).
 * A Vercel só serve o site e emite o SSL para domínios cadastrados no projeto;
 * aqui o cadastro acompanha o que a agência ou o cliente faz no painel.
 * O token fica só no servidor (variável VERCEL_API_TOKEN).
 */

const API = "https://api.vercel.com"
const TIMEOUT_MS = 10_000

interface VercelConfig {
  token: string
  project: string
  teamId: string | undefined
  gitBranch: string | undefined
}

function config(): VercelConfig | null {
  const env = serverEnv()
  const token = env.VERCEL_API_TOKEN
  const project = env.VERCEL_PROJECT_ID ?? process.env.VERCEL_PROJECT_ID
  if (!token || !project) return null
  // No Preview, o domínio vai para a branch do próprio deploy (ex.: develop).
  const previewBranch = process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_GIT_COMMIT_REF : undefined
  return { token, project, teamId: env.VERCEL_TEAM_ID, gitBranch: env.VERCEL_DOMAIN_GIT_BRANCH ?? previewBranch }
}

export const vercelDomainsEnabled = () => config() !== null

export type VercelResult = { ok: true } | { ok: false; error: string }

interface VercelError {
  error?: { code?: string; message?: string }
}

async function call(cfg: VercelConfig, method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  const url = new URL(path, API)
  if (cfg.teamId) url.searchParams.set("teamId", cfg.teamId)
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : null,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const data: unknown = await res.json().catch(() => null)
  return { status: res.status, data }
}

const errorOf = (data: unknown) => (data as VercelError | null)?.error ?? {}
const project = (cfg: VercelConfig) => encodeURIComponent(cfg.project)

function friendly(status: number, data: unknown): string {
  const { code, message } = errorOf(data)
  if (status === 401 || status === 403) return "A Vercel recusou o token configurado no servidor (VERCEL_API_TOKEN)."
  if (code === "domain_already_in_use" || code === "domain_taken") return "Este domínio já está ligado a outro projeto na Vercel. Remova-o de lá e tente de novo."
  if (code === "invalid_domain") return "A Vercel não aceitou este endereço de domínio."
  if (status === 429) return "Muitas solicitações à Vercel. Tente de novo em alguns minutos."
  return message ? `Vercel: ${message}` : "A Vercel não respondeu como esperado."
}

/** Cadastra o domínio no projeto (idempotente). `null` = integração desligada. */
export async function addVercelDomain(hostname: string): Promise<VercelResult | null> {
  const cfg = config()
  if (!cfg) return null
  try {
    const { status, data } = await call(cfg, "POST", `/v10/projects/${project(cfg)}/domains`, {
      name: hostname,
      ...(cfg.gitBranch ? { gitBranch: cfg.gitBranch } : {}),
    })
    if (status >= 200 && status < 300) return { ok: true }
    // Já cadastrado: só vale se for neste projeto.
    if (status === 409) {
      const existing = await call(cfg, "GET", `/v9/projects/${project(cfg)}/domains/${encodeURIComponent(hostname)}`)
      if (existing.status === 200) return { ok: true }
    }
    logger.warn({ status, code: errorOf(data).code, hostname }, "vercel: falha ao cadastrar domínio")
    return { ok: false, error: friendly(status, data) }
  } catch (err) {
    logger.warn({ err, hostname }, "vercel: erro ao cadastrar domínio")
    return { ok: false, error: "Não foi possível falar com a Vercel agora." }
  }
}

/** Remove o domínio do projeto (sem erro se já não estiver lá). */
export async function removeVercelDomain(hostname: string): Promise<VercelResult | null> {
  const cfg = config()
  if (!cfg) return null
  try {
    const { status, data } = await call(cfg, "DELETE", `/v9/projects/${project(cfg)}/domains/${encodeURIComponent(hostname)}`)
    if ((status >= 200 && status < 300) || status === 404) return { ok: true }
    logger.warn({ status, code: errorOf(data).code, hostname }, "vercel: falha ao remover domínio")
    return { ok: false, error: friendly(status, data) }
  } catch (err) {
    logger.warn({ err, hostname }, "vercel: erro ao remover domínio")
    return { ok: false, error: "Não foi possível falar com a Vercel agora." }
  }
}

interface ProjectDomain {
  verified?: boolean
  verification?: { type?: string; domain?: string; value?: string }[]
}
interface DomainConfig {
  misconfigured?: boolean
  recommendedCNAME?: { rank?: number; value?: string }[]
  recommendedIPv4?: { rank?: number; value?: string[] }[]
}

/**
 * Situação do domínio na Vercel: cadastrado, posse confirmada (quando a Vercel
 * pede o TXT `_vercel`) e DNS apontando para ela. Cadastra se faltar.
 */
export async function vercelDomainStatus(hostname: string): Promise<VercelResult | null> {
  const cfg = config()
  if (!cfg) return null
  try {
    const path = `/v9/projects/${project(cfg)}/domains/${encodeURIComponent(hostname)}`
    let info = await call(cfg, "GET", path)
    if (info.status === 404) {
      const added = await addVercelDomain(hostname)
      if (added && !added.ok) return added
      info = await call(cfg, "GET", path)
    }
    if (info.status !== 200) return { ok: false, error: friendly(info.status, info.data) }
    let domain = info.data as ProjectDomain
    if (domain.verified === false) {
      const verify = await call(cfg, "POST", `${path}/verify`)
      if (verify.status === 200) domain = verify.data as ProjectDomain
    }
    if (domain.verified === false) {
      const txt = (domain.verification ?? []).find((v) => v.type === "TXT")
      return {
        ok: false,
        error: txt?.domain && txt.value
          ? `A Vercel pede para confirmar a posse: crie um registro TXT ${txt.domain} com o valor ${txt.value}.`
          : "A Vercel ainda não confirmou a posse deste domínio.",
      }
    }
    const conf = await call(cfg, "GET", `/v6/domains/${encodeURIComponent(hostname)}/config`)
    const c = conf.data as DomainConfig | null
    if (conf.status === 200 && c?.misconfigured) {
      const cname = c.recommendedCNAME?.sort((a, b) => (a.rank ?? 9) - (b.rank ?? 9))[0]?.value
      const ips = c.recommendedIPv4?.sort((a, b) => (a.rank ?? 9) - (b.rank ?? 9))[0]?.value
      const hint = [cname ? `CNAME ${cname.replace(/\.$/, "")}` : null, ips?.length ? `A ${ips.join(", ")}` : null].filter(Boolean).join(" ou ")
      return { ok: false, error: `O DNS ainda não aponta para a Vercel${hint ? ` (use ${hint})` : ""}. A propagação pode levar algumas horas.` }
    }
    return { ok: true }
  } catch (err) {
    logger.warn({ err, hostname }, "vercel: erro ao consultar domínio")
    return { ok: false, error: "Não foi possível consultar a Vercel agora. Tente de novo em instantes." }
  }
}
