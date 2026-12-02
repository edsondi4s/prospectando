/**
 * Content-Security-Policy do painel administrativo.
 * Scripts somente com nonce por requisição + 'strict-dynamic'; sem inline/eval
 * em produção. Conexões permitidas apenas à própria origem e ao Supabase.
 */
export function buildAdminCsp(options: {
  nonce: string
  supabaseUrl?: string | undefined
  dev: boolean
  /** Libera os tiles do OpenStreetMap (somente na rota de prospecção). */
  osmTiles?: boolean | undefined
}): string {
  const { nonce, supabaseUrl, dev, osmTiles } = options
  const supabase = supabaseUrl ? new URL(supabaseUrl) : null
  const connect = ["'self'"]
  const img = ["'self'", "data:", "blob:"]
  if (supabase) {
    connect.push(supabase.origin, `${supabase.protocol === "https:" ? "wss" : "ws"}://${supabase.host}`)
    img.push(supabase.origin)
  }
  if (dev) connect.push("ws:")
  const font = ["'self'"]
  const style = ["'self'", "'unsafe-inline'"]
  // Tiles são apenas imagens: nenhum script ou conexão de terceiros é liberado.
  if (osmTiles) img.push("https://tile.openstreetmap.org")

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": style,
    "img-src": img,
    "font-src": font,
    "connect-src": connect,
    "frame-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
  }
  const csp = Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ")
  return dev ? csp : `${csp}; upgrade-insecure-requests`
}

export function generateNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
}
