import { describe, expect, it } from "vitest"
import { checkDomain, type DnsLookup } from "./domains"

const err = (code: string) => Object.assign(new Error(code), { code })
function fakeDns(records: { txt?: string[][]; cname?: string[]; a?: Record<string, string[]>; fail?: string }): DnsLookup {
  return {
    txt: async () => {
      if (records.fail) throw err(records.fail)
      if (!records.txt) throw err("ENODATA")
      return records.txt
    },
    cname: async () => {
      if (!records.cname) throw err("ENODATA")
      return records.cname
    },
    a: async (name) => {
      const ips = records.a?.[name]
      if (!ips) throw err("ENOTFOUND")
      return ips
    },
  }
}

const TOKEN = "a".repeat(32)

describe("verificação de domínio", () => {
  it("exige o TXT com o token", async () => {
    expect(await checkDomain("www.padaria.com.br", TOKEN, {}, fakeDns({}))).toMatchObject({ ok: false, transient: false })
    expect(await checkDomain("www.padaria.com.br", TOKEN, {}, fakeDns({ txt: [[`leadstudio-verify=${TOKEN}`]] }))).toEqual({ ok: true })
  })

  it("aceita TXT dividido em partes", async () => {
    expect(await checkDomain("x.com.br", TOKEN, {}, fakeDns({ txt: [["leadstudio-verify=", TOKEN]] }))).toEqual({ ok: true })
  })

  it("confere o apontamento quando o destino está configurado", async () => {
    const txt = [[`leadstudio-verify=${TOKEN}`]]
    const target = { cname: "sites.meusites.com.br" }
    expect(await checkDomain("www.p.com.br", TOKEN, target, fakeDns({ txt, cname: ["sites.meusites.com.br."] }))).toEqual({ ok: true })
    expect(await checkDomain("p.com.br", TOKEN, target, fakeDns({ txt, a: { "p.com.br": ["1.2.3.4"], "sites.meusites.com.br": ["1.2.3.4"] } }))).toEqual({ ok: true })
    expect(await checkDomain("p.com.br", TOKEN, target, fakeDns({ txt, a: { "p.com.br": ["9.9.9.9"], "sites.meusites.com.br": ["1.2.3.4"] } }))).toMatchObject({
      ok: false,
      transient: false,
    })
    expect(await checkDomain("p.com.br", TOKEN, { ips: ["5.6.7.8"] }, fakeDns({ txt, a: { "p.com.br": ["5.6.7.8"] } }))).toEqual({ ok: true })
  })

  it("marca falha temporária do DNS", async () => {
    expect(await checkDomain("p.com.br", TOKEN, {}, fakeDns({ fail: "ETIMEOUT" }))).toMatchObject({ ok: false, transient: true })
  })
})
