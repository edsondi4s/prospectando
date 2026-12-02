import { describe, expect, it, vi } from "vitest"
import {
  buildLocalityIndex,
  createLocalitiesClient,
  IBGE_MUNICIPIOS_URL,
  normalizeCep,
  parseIbgeMunicipios,
  parseViaCep,
  searchLocalities,
} from "./localities"

const IBGE = [
  { "municipio-id": 3550308, "municipio-nome": "São Paulo", "UF-sigla": "SP", "UF-nome": "São Paulo" },
  { "municipio-id": 3509502, "municipio-nome": "Campinas", "UF-sigla": "SP", "UF-nome": "São Paulo" },
  { "municipio-id": 2504009, "municipio-nome": "Campina Grande", "UF-sigla": "PB", "UF-nome": "Paraíba" },
  { "municipio-id": 3304557, "municipio-nome": "Rio de Janeiro", "UF-sigla": "RJ", "UF-nome": "Rio de Janeiro" },
  { "municipio-id": 3548708, "municipio-nome": "São Bernardo do Campo", "UF-sigla": "SP", "UF-nome": "São Paulo" },
  { "municipio-id": "x", "municipio-nome": "Inválido", "UF-sigla": "SP" },
  { "municipio-id": 1, "municipio-nome": "Sem UF", "UF-sigla": "XX" },
]

const index = buildLocalityIndex(parseIbgeMunicipios(IBGE))
const labels = (q: string) => searchLocalities(index, q).map((l) => `${l.kind}:${l.name}/${l.uf}`)

describe("localidades: IBGE", () => {
  it("ignora itens malformados", () => {
    expect(parseIbgeMunicipios(IBGE)).toHaveLength(5)
    expect(() => parseIbgeMunicipios({})).toThrow()
  })

  it("busca cidades sem acento e por prefixo", () => {
    expect(labels("campin")).toEqual(["city:Campina Grande/PB", "city:Campinas/SP"])
    expect(labels("sao paulo")).toEqual(["state:São Paulo/SP", "city:São Paulo/SP"])
  })

  it("filtra pela UF no fim e reconhece a sigla sozinha", () => {
    expect(labels("campina sp")).toEqual(["city:Campinas/SP"])
    expect(labels("Campinas - SP")).toEqual(["city:Campinas/SP"])
    expect(labels("rj")[0]).toBe("state:Rio de Janeiro/RJ")
  })

  it("encontra palavra no meio do nome e respeita o limite", () => {
    expect(labels("campo")).toEqual(["city:São Bernardo do Campo/SP"])
    expect(searchLocalities(index, "s", 2)).toHaveLength(2)
    expect(searchLocalities(index, "   ")).toEqual([])
  })
})

describe("localidades: CEP", () => {
  it("normaliza formatos de CEP", () => {
    expect(normalizeCep("05422-010")).toBe("05422-010")
    expect(normalizeCep("05422010")).toBe("05422-010")
    expect(normalizeCep("05.422-010")).toBe("05422-010")
    expect(normalizeCep("0542201")).toBeNull()
    expect(normalizeCep("Rua 05422010")).toBeNull()
  })

  it("lê a resposta do ViaCEP", () => {
    expect(
      parseViaCep({ cep: "05422-010", logradouro: "Rua Teodoro Sampaio", bairro: "Pinheiros", localidade: "São Paulo", uf: "SP", ibge: "3550308" }),
    ).toEqual({ cep: "05422-010", street: "Rua Teodoro Sampaio", district: "Pinheiros", city: "São Paulo", uf: "SP", ibge: 3550308 })
    expect(parseViaCep({ erro: "true" })).toBeNull()
    expect(parseViaCep({ cep: "1", localidade: "X", uf: "ZZ" })).toBeNull()
  })
})

describe("localidades: cliente", () => {
  function json(body: unknown) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  }

  it("baixa o IBGE uma vez e reaproveita", async () => {
    const fetch = vi.fn((_url: string, _init: RequestInit) => json(IBGE))
    const client = createLocalitiesClient({ userAgent: "t", fetch })
    const [a, b] = await Promise.all([client.search("campinas"), client.search("rio")])
    expect(a[0]?.name).toBe("Campinas")
    expect(b[0]?.name).toBe("Rio de Janeiro")
    await client.search("sao")
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]?.[0]).toBe(IBGE_MUNICIPIOS_URL)
  })

  it("com o IBGE fora do ar ainda lista estados", async () => {
    const client = createLocalitiesClient({ userAgent: "t", fetch: () => Promise.resolve(new Response("", { status: 503 })) })
    expect((await client.search("minas")).map((l) => l.name)).toEqual(["Minas Gerais"])
  })

  it("consulta CEP no ViaCEP com cache e rejeita CEP inválido sem rede", async () => {
    const fetch = vi.fn((_url: string, _init: RequestInit) => json({ cep: "01001-000", localidade: "São Paulo", uf: "SP", bairro: "Sé" }))
    const client = createLocalitiesClient({ userAgent: "t", fetch })
    expect(await client.lookupCep("123")).toBeNull()
    expect((await client.lookupCep("01001000"))?.district).toBe("Sé")
    await client.lookupCep("01001-000")
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]?.[0]).toBe("https://viacep.com.br/ws/01001000/json/")
  })
})
