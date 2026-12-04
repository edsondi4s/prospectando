import { EventEmitter } from "node:events"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const { waitForReady } = await import("./generation")

class FakeClient extends EventEmitter {
  status = "connecting"
}

describe("espera da conexão com o Redis", () => {
  it("já pronta: segue na hora", async () => {
    const c = new FakeClient()
    c.status = "ready"
    await expect(waitForReady(c)).resolves.toBeUndefined()
  })

  it("abrindo: espera ficar pronta (primeira consulta depois que o servidor sobe)", async () => {
    const c = new FakeClient()
    const p = waitForReady(c, 1_000)
    setTimeout(() => {
      c.status = "ready"
      c.emit("ready")
    }, 20)
    await expect(p).resolves.toBeUndefined()
    expect(c.listenerCount("ready") + c.listenerCount("error")).toBe(0)
  })

  it("Redis desligado: falha com o erro da conexão ou por tempo", async () => {
    const c = new FakeClient()
    const p = waitForReady(c, 1_000)
    c.emit("error", new Error("ECONNREFUSED"))
    await expect(p).rejects.toThrow("ECONNREFUSED")
    await expect(waitForReady(new FakeClient(), 10)).rejects.toThrow("timeout")
  })
})
