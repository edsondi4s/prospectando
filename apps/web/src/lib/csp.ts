/**
 * Content-Security-Policy do painel administrativo.
 * Scripts somente com nonce por requisição + 'strict-dynamic'; sem inline/eval
 * em produção. Conexões permitidas apenas à própria origem e ao Supabase.
 */
export function buildAdminCsp(options: {
  nonce: string
  supabaseUrl?: string | undefined
  dev: boolean
  /** Landing pública ("/"): libera imagens, conexões e iframes https dos pixels e scripts de marketing. */
  landing?: boolean
}): string {
  const { nonce, supabaseUrl, dev, landing = false } = options
  const supabase = supabaseUrl ? new URL(supabaseUrl) : null
  const connect = ["'self'"]
  // Fotos de banco licenciado usadas nos sites gerados: Unsplash pela CDN
  // (Pexels e cópias do Pixabay no Supabase só para sites antigos) e a
  // miniatura do vídeo do YouTube da abertura.
  const img = ["'self'", "data:", "blob:", "https://images.pexels.com", "https://images.unsplash.com", "https://i.ytimg.com"]
  const media = ["'self'", "https://videos.pexels.com"]
  if (supabase) {
    connect.push(supabase.origin, `${supabase.protocol === "https:" ? "wss" : "ws"}://${supabase.host}`)
    img.push(supabase.origin)
    media.push(supabase.origin)
  }
  if (dev) connect.push("ws:")
  const font = ["'self'"]
  const style = ["'self'", "'unsafe-inline'"]
  const frame = ["https://www.youtube-nocookie.com"]
  if (landing) {
    // Pixels e ferramentas de marketing carregam imagens, iframes e chamadas
    // de vários domínios. Scripts continuam só com nonce (strict-dynamic).
    for (const list of [img, media, font, connect, frame]) list.push("https:")
  }

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": style,
    "img-src": img,
    "media-src": media,
    "font-src": font,
    "connect-src": connect,
    // Só o player do YouTube sem cookies (vídeo de fundo da abertura na prévia).
    "frame-src": frame,
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    // O botão "Quero este site" (POST) redireciona para a página de pagamento do Stripe.
    "form-action": ["'self'", "https://checkout.stripe.com"],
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

/**
 * CSP dos sites publicados (domínio do cliente, sem sessão do painel).
 * Scripts: só os com nonce (inclui os snippets das integrações e os scripts
 * aprovados) e o que eles carregarem ('strict-dynamic'). Imagens, conexões e
 * iframes https liberados para pixels, mapas e vídeos incorporados.
 */
export function buildSiteCsp(options: { nonce: string; dev: boolean }): string {
  const { nonce, dev } = options
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline' e https: só valem em navegadores antigos (ignorados com nonce + strict-dynamic).
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-inline'", "https:", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", "https:"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "media-src": ["'self'", "blob:", "https:"],
    "font-src": ["'self'", "data:", "https:"],
    "connect-src": ["'self'", "https:", "wss:", ...(dev ? ["ws:"] : [])],
    "frame-src": ["https:"],
    "frame-ancestors": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", "https:"],
    "worker-src": ["'self'", "blob:"],
  }
  const csp = Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ")
  return dev ? csp : `${csp}; upgrade-insecure-requests`
}
