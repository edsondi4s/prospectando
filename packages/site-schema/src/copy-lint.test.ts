import { describe, expect, it } from "vitest"
import { isAllCaps, isGenericActionLabel, lintCopy, templateChrome } from "./copy-lint"

describe("copy-lint", () => {
  it("detecta caixa alta, mas aceita siglas isoladas", () => {
    expect(isAllCaps("NOSSOS SERVIÇOS")).toBe(true)
    expect(isAllCaps("Atendimento SUS e convênios")).toBe(false)
    expect(isAllCaps("Padaria Pão Dourado")).toBe(false)
  })

  it("detecta rótulos de ação vagos", () => {
    expect(isGenericActionLabel("Saiba mais")).toBe(true)
    expect(isGenericActionLabel("CLIQUE AQUI!")).toBe(true)
    expect(isGenericActionLabel("Enviar")).toBe(true)
    expect(isGenericActionLabel("Pedir orçamento")).toBe(false)
    expect(isGenericActionLabel("Ligar para a padaria")).toBe(false)
  })

  it("detecta enfeites de template", () => {
    expect(templateChrome("Ver cardápio →")).not.toBeNull()
    expect(templateChrome("Pães · Bolos · Salgados")).not.toBeNull()
    expect(templateChrome("Serviços — o que fazemos")).not.toBeNull()
    expect(templateChrome("Pães feitos todos os dias")).toBeNull()
  })

  it("aplica as regras conforme o papel do texto", () => {
    expect(lintCopy("SAIBA MAIS", "action").map((i) => i.rule)).toEqual(["copy.all_caps", "copy.generic_action"])
    expect(lintCopy("TEXTO CORRIDO EM CAIXA ALTA", "body")).toEqual([])
    expect(lintCopy("Encomendar bolo", "action")).toEqual([])
  })
})
