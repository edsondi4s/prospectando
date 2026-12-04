/**
 * Content-Security-Policy do painel administrativo.
 * Scripts somente com nonce por requisição + 'strict-dynamic'; sem inline/eval
 * em produção. Conexões permitidas apenas à própria origem e ao Supabase.
 */
export function buildAdminCsp(options: {
  nonce: string
  supabaseUrl?: string | undefined
  dev: boolean
}): string {
  const { nonce, supabaseUrl, dev } = options
  const supabase = supabaseUrl ? new URL(supabaseUrl) : null
  const connect = ["'self'"]
  // Fotos e vídeos de banco licenciado usados nos sites gerados: Pexels e
  // Unsplash pela CDN deles; Pixabay só nas prévias da busca (o site usa a
  // cópia no Storage do Supabase).
  const img = ["'self'", "data:", "blob:", "https://images.pexels.com", "https://images.unsplash.com", "https://pixabay.com", "https://cdn.pixabay.com"]
  const media = ["'self'", "https://videos.pexels.com", "https://cdn.pixabay.com"]
  if (supabase) {
    connect.push(supabase.origin, `${supabase.protocol === "https:" ? "wss" : "ws"}://${supabase.host}`)
    img.push(supabase.origin)
    media.push(supabase.origin)
  }
  if (dev) connect.push("ws:")
  const font = ["'self'"]
  const style = ["'self'", "'unsafe-inline'"]

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": style,
    "img-src": img,
    "media-src": media,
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
