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
    return [{ source: "/:path*", headers: securityHeaders }]
  },
}

export default nextConfig
