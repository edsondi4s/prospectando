import { Writable } from "node:stream"
import { pino } from "pino"
import { describe, expect, it } from "vitest"
import { REDACT_PATHS, serializeError } from "./index"

describe("logger", () => {
  it("remove segredos", () => {
    const lines: string[] = []
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk))
        cb()
      },
    })
    const log = pino({ redact: { paths: [...REDACT_PATHS], censor: "[redacted]" } }, stream)
    log.info({ password: "p@ss", user: { token: "abc" }, headers: { authorization: "Bearer x" } }, "x")
    const out = lines.join("")
    expect(out).not.toContain("p@ss")
    expect(out).not.toContain("abc")
    expect(out).not.toContain("Bearer x")
  })

  it("serializa erros desconhecidos", () => {
    expect(serializeError(new TypeError("x")).name).toBe("TypeError")
    expect(serializeError({ a: 1 }).message).toBe("Erro desconhecido")
  })
})
