import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { initialsOf } from "./avatar"
import { Button } from "./button"

describe("Button", () => {
  it("desabilita e sinaliza carregamento", () => {
    render(<Button loading>Salvar</Button>)
    const btn = screen.getByRole("button")
    expect(btn).toHaveProperty("disabled", true)
    expect(btn.getAttribute("aria-busy")).toBe("true")
  })
})

describe("initialsOf", () => {
  it.each([
    ["Ana Souza", "AS"],
    ["joao.silva@x.com", "JS"],
    ["maria@x.com", "MA"],
  ])("%s → %s", (input, expected) => {
    expect(initialsOf(input)).toBe(expected)
  })
})
