import localFont from "next/font/local"

/**
 * Tipografia do painel (DESIGN.md — Resolutai), auto-hospedada.
 * - Poppins: interface, texto e botões.
 * - Newsreader: títulos de exibição. Substitui a Sentient do design original,
 *   que não tem distribuição em pacote (só Fontshare).
 * `display: "optional"` evita troca tardia de fonte (LCP); o fallback tem
 * métricas ajustadas para não causar layout shift.
 */
export const poppins = localFont({
  src: [
    { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-300-normal.woff2", weight: "300" },
    { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-500-normal.woff2", weight: "500" },
    { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-600-normal.woff2", weight: "600" },
  ],
  variable: "--font-poppins",
  display: "optional",
  preload: true,
  adjustFontFallback: "Arial",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
})

export const newsreader = localFont({
  src: "../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2",
  variable: "--font-newsreader",
  weight: "200 800",
  display: "optional",
  preload: true,
  adjustFontFallback: "Times New Roman",
  fallback: ["ui-serif", "Georgia", "serif"],
})
