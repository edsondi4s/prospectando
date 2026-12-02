/**
 * IP do cliente a partir de cabeçalhos do proxy de borda confiável
 * (Vercel/CDN). Informativo — nunca usado para autorização.
 */
export function clientIp(h: Headers): string | null {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim()
  const candidate = forwarded || h.get("x-real-ip")?.trim() || null
  if (!candidate) return null
  return /^[0-9a-fA-F:.]{3,45}$/.test(candidate) ? candidate : null
}
