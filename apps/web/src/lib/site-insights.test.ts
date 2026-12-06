import { describe, expect, it } from "vitest"
import { buildHighlights, delta, formatDuration, parseInsights } from "./site-insights"

const raw = {
  days: 30,
  tz: "America/Sao_Paulo",
  live: 2,
  totals: {
    current: { visitors: 120, pageviews: 300, conversions: 18, converters: 15, sessions: 140, bounces: 50, avgEngagedSeconds: 75.4, avgScroll: 62 },
    previous: { visitors: 100, pageviews: 250, conversions: 10, converters: 9, sessions: 110, bounces: 40, avgEngagedSeconds: 60, avgScroll: 55 },
  },
  daily: [{ day: "2026-12-05T00:00:00", visitors: 4, pageviews: 9, conversions: 1 }],
  sources: [
    { source: "instagram", visitors: 60, paid: false },
    { source: "google", visitors: 40, paid: true },
    { source: "direct", visitors: 20, paid: false },
  ],
  campaigns: [],
  pages: [{ path: "/", pageviews: 250, visitors: 110 }],
  devices: [
    { device: "mobile", visitors: 90 },
    { device: "desktop", visitors: 30 },
  ],
  browsers: [],
  systems: [],
  cities: [{ city: "Fortaleza", region: "CE", country: "BR", visitors: 70 }],
  conversions: [
    { kind: "whatsapp", count: 12, visitors: 10 },
    { kind: "phone", count: 6, visitors: 5 },
  ],
  hours: [{ hour: 19, pageviews: 40 }, { hour: 9, pageviews: 10 }],
  weekdays: [{ weekday: 6, pageviews: 70 }, { weekday: 1, pageviews: 20 }],
  clickTargets: [],
  newVisitors: 90,
}

describe("insights do site", () => {
  it("normaliza o dia e tolera campos ausentes", () => {
    const parsed = parseInsights(raw)
    expect(parsed?.daily[0]?.day).toBe("2026-12-05")
    expect(parseInsights({ days: 7, live: 0, totals: null, newVisitors: 0 })?.sources).toEqual([])
  })

  it("resume em linguagem simples", () => {
    const parsed = parseInsights(raw)
    if (!parsed) throw new Error("parse")
    expect(buildHighlights(parsed)).toEqual([
      "120 pessoas visitaram o site nos últimos 30 dias, 20% a mais que no período anterior.",
      "18 contatos gerados pelo site (13% dos visitantes entraram em contato).",
      "O canal de contato mais usado foi: cliques no whatsapp.",
      "A maior parte dos visitantes chegou por Instagram (50%).",
      "75% das visitas foram pelo celular.",
      "O site é mais visitado aos sábados, por volta das 19h.",
      "Cidade com mais visitantes: Fortaleza (CE).",
      "Cada visita dura em média 1min 15s com o site aberto.",
    ])
  })

  it("sem visitas, sem frases", () => {
    const parsed = parseInsights({ ...raw, totals: null })
    expect(parsed && buildHighlights(parsed)).toEqual([])
  })

  it("calcula variação e duração", () => {
    expect(delta(120, 100)).toBe(20)
    expect(delta(5, 0)).toBeNull()
    expect(formatDuration(42)).toBe("42s")
    expect(formatDuration(120)).toBe("2min")
  })
})
