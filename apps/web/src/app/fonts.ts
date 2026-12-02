import localFont from "next/font/local"

/**
 * Geist (auto-hospedada). `display: "optional"` evita a troca tardia de fonte
 * que atrasaria o LCP em conexões lentas; o fallback tem métricas ajustadas
 * (size-adjust) para não causar layout shift.
 */
export const geistSans = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "optional",
  preload: true,
  adjustFontFallback: "Arial",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
})
