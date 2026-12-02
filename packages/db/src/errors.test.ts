import { describe, expect, it } from "vitest"
import { dbErrorMessage, toDbErrorCode } from "./errors"

describe("toDbErrorCode", () => {
  it("usa o HINT conhecido", () => {
    expect(toDbErrorCode({ code: "P0001", hint: "last_admin" })).toBe("last_admin")
  })
  it("cai para o SQLSTATE", () => {
    expect(toDbErrorCode({ code: "42501", hint: null })).toBe("forbidden")
    expect(toDbErrorCode({ code: "PGRST116" })).toBe("not_found")
  })
  it("não vaza mensagens internas", () => {
    expect(dbErrorMessage({ code: "XX000", message: "internal: relation secret" })).toBe(
      "Não foi possível concluir a operação. Tente novamente.",
    )
  })
})
