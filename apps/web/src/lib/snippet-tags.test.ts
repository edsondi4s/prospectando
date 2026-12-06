import { trackingSnippet } from "@leadstudio/site-schema"
import { describe, expect, it } from "vitest"
import { snippetTags } from "./snippet-tags"

describe("snippets das integrações", () => {
  it("separa script externo e inline do GA4", () => {
    const { scripts } = snippetTags(trackingSnippet("ga4", "G-ABC1234").head)
    expect(scripts[0]).toEqual({ src: "https://www.googletagmanager.com/gtag/js?id=G-ABC1234" })
    expect(scripts[1]?.code).toContain("gtag('config','G-ABC1234')")
  })
  it("mantém o noscript do Meta Pixel", () => {
    const snippet = trackingSnippet("meta_pixel", "123456789012")
    expect(snippetTags(snippet.bodyStart ?? "").noscript[0]).toContain("facebook.com/tr?id=123456789012")
  })
})
