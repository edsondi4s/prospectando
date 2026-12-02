/**
 * Normaliza destinos de redirecionamento vindos de entrada do usuário
 * (ex.: `?next=`), aceitando apenas caminhos relativos da própria aplicação.
 * Previne open redirect (`//evil.com`, `/\evil.com`, `https://...`, `javascript:`).
 */
export function safeRedirectPath(input: unknown, fallback = "/"): string {
  if (typeof input !== "string" || input.length === 0 || input.length > 2048) return fallback
  if (!input.startsWith("/") || input.startsWith("//") || input.startsWith("/\\")) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(input)) return fallback
  try {
    const url = new URL(input, "http://internal.invalid")
    if (url.origin !== "http://internal.invalid") return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}
