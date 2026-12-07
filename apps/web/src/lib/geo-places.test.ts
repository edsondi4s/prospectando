import { describe, expect, it } from "vitest"
import { anglesFor, parsePlaces } from "./geo-places"

const row = (o: Record<string, unknown>) => ({ lat: null, lon: null, country: null, region: null, city: null, visitors: 1, live: 0, ...o })

describe("parsePlaces", () => {
  it("usa as coordenadas e soma pontos no mesmo lugar", () => {
    const places = parsePlaces([
      row({ lat: -3.7, lon: -38.5, country: "BR", region: "CE", city: "Fortaleza", visitors: 5, live: 1 }),
      row({ lat: -3.7, lon: -38.5, country: "BR", region: "CE", city: "Fortaleza", visitors: 2 }),
    ])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ label: "Fortaleza · CE", visitors: 7, live: 1, approximate: false })
  })

  it("sem coordenadas, cai na capital do estado ou no centro do país", () => {
    const places = parsePlaces([row({ country: "BR", region: "SP", city: "Campinas", visitors: 3 }), row({ country: "US", region: "VA", city: "Ashburn" }), row({ country: "ZZ" })])
    expect(places.map((p) => [p.lat, p.lon, p.approximate])).toEqual([[-23.55, -46.63, true], [39.8, -98.6, true]])
    expect(places[1]?.label).toContain("Estados Unidos")
  })

  it("ignora formato inesperado", () => {
    expect(parsePlaces(null)).toEqual([])
    expect(parsePlaces([{ lat: 999 }])).toEqual([])
  })

  it("ângulos deixam o ponto de frente", () => {
    expect(anglesFor(0, 90).phi).toBeCloseTo(Math.PI)
    expect(anglesFor(45, 0).theta).toBeCloseTo(Math.PI / 4)
  })
})
