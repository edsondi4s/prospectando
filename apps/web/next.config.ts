import type { NextConfig } from "next"

/**
 * Cabeçalhos de segurança estáticos. A Content-Security-Policy (com nonce por
 * requisição) e o X-Robots-Tag são aplicados em `src/proxy.ts`.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
]

/**
 * Sites publicados (domínios dos clientes): HSTS sem includeSubDomains/preload
 * (não podemos impor isso ao domínio de terceiros) e incorporação só na mesma origem.
 */
const siteHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), usb=()" },
]

/** Host do painel (os demais hosts são sites publicados — ver src/lib/site-host.ts). */
const appHost = (() => {
  try {
    return process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL).hostname : null
  } catch {
    return null
  }
})()
const hostPattern = appHost ? `${appHost.split(".").join("\\.")}(:\\d+)?` : null

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: [
    "@leadstudio/ui",
    "@leadstudio/security",
    "@leadstudio/db",
    "@leadstudio/observability",
    "@leadstudio/ai",
    "@leadstudio/queue",
    "@leadstudio/site-schema",
  ],
  serverExternalPackages: ["pino", "ioredis", "bullmq"],
  experimental: {
    serverActions: { bodySizeLimit: "1mb" },
  },
  async headers() {
    if (!hostPattern) return [{ source: "/:path*", headers: securityHeaders }]
    return [
      { source: "/:path*", has: [{ type: "host", value: hostPattern }], headers: securityHeaders },
      { source: "/:path*", missing: [{ type: "host", value: hostPattern }], headers: siteHeaders },
    ]
  },
}

export default nextConfig
