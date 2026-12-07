import { describe, expect, it } from "vitest"
import { geoFromHeaders, summarizeUserAgent } from "./user-agent"

describe("resumo do user agent", () => {
  it("identifica celular, navegador e sistema", () => {
    expect(summarizeUserAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36")).toEqual({
      device: "mobile", browser: "Chrome", os: "Android", bot: false,
    })
    expect(summarizeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")).toMatchObject({
      device: "mobile", browser: "Safari", os: "iOS",
    })
    expect(summarizeUserAgent("Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Safari/604.1").device).toBe("tablet")
    expect(summarizeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0")).toMatchObject({
      device: "desktop", browser: "Edge", os: "Windows",
    })
  })

  it("marca robôs e prévias de link", () => {
    expect(summarizeUserAgent("Googlebot/2.1 (+http://www.google.com/bot.html)").bot).toBe(true)
    expect(summarizeUserAgent("WhatsApp/2.23.20.0").bot).toBe(true)
    expect(summarizeUserAgent("").bot).toBe(true)
  })

  it("lê a localização dos cabeçalhos da borda", () => {
    const h = new Headers({ "x-vercel-ip-country": "br", "x-vercel-ip-city": "S%C3%A3o%20Paulo", "x-vercel-ip-country-region": "SP" })
    expect(geoFromHeaders(h)).toEqual({ country: "BR", region: "SP", city: "São Paulo", lat: null, lon: null })
    expect(geoFromHeaders(new Headers({ "x-vercel-ip-latitude": "-3.7319", "x-vercel-ip-longitude": "-38.5267" }))).toMatchObject({ lat: "-3.7319", lon: "-38.5267" })
    expect(geoFromHeaders(new Headers({ "x-vercel-ip-latitude": "95", "x-vercel-ip-longitude": "abc" }))).toMatchObject({ lat: null, lon: null })
    expect(geoFromHeaders(new Headers({ "cf-ipcountry": "XX" }))).toEqual({ country: null, region: null, city: null, lat: null, lon: null })
  })
})
