/**
 * Endereço público do painel (links de convite, compartilhamento, e-mails,
 * metadados). Vem de NEXT_PUBLIC_APP_URL; na Vercel, se ele estiver vazio ou
 * apontando para localhost (ex.: importado do .env.local), usa o domínio de
 * produção que a própria Vercel informa (VERCEL_PROJECT_PRODUCTION_URL). Fora
 * da Vercel nada é inventado: sem valor, continua "não configurado".
 */
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/

function hostOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

export function resolveAppUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const configured = env.NEXT_PUBLIC_APP_URL?.trim() || undefined
  const host = hostOf(configured)
  const onVercel = env.VERCEL === "1"
  if (onVercel && (!configured || (host !== null && LOCAL.test(host)))) {
    // Em Preview, o domínio de produção levaria links do dev para a produção.
    const vercelHost =
      env.VERCEL_ENV === "preview"
        ? env.VERCEL_BRANCH_URL?.trim() || env.VERCEL_URL?.trim()
        : env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || env.VERCEL_URL?.trim()
    if (vercelHost && /^[a-z0-9.-]{3,253}$/i.test(vercelHost)) return `https://${vercelHost.toLowerCase()}`
  }
  return configured?.replace(/\/$/, "")
}
