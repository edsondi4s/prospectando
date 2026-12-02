import { describe, expect, it } from "vitest"
import { safeRedirectPath } from "./redirect"

describe("safeRedirectPath", () => {
  it.each([
    ["/o/acme", "/o/acme"],
    ["/o/acme?tab=1#x", "/o/acme?tab=1#x"],
    ["/a/../b", "/b"],
  ])("aceita %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected)
  })

  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "evil.com",
    "/\u0000x",
    "/foo\\bar",
    "",
    null,
    undefined,
    42,
    "/" + "a".repeat(3000),
  ])("rejeita %s", (input) => {
    expect(safeRedirectPath(input, "/fallback")).toBe("/fallback")
  })
})
