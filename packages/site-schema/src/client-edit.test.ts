import { describe, expect, it } from "vitest"
import { applyClientEdits, ClientEditError } from "./client-edit"
import { findSection, sectionSource, setSectionPhoto, updateSection, updateTheme } from "./index"
import { buildStarterSite } from "./starter"

const base = buildStarterSite({ name: "Pet Shop Garfield", category: "Pet shop", niche: "Pet shop", phone_display: "(85) 99999-0000", email: null, address: null, city: "Fortaleza", state: "CE", rating: null, ratings_count: null } as never)
const page = must(base.pages[0])
const first = must(page.root.children?.[0])
const asset = { kind: "asset", assetId: "11111111-1111-4111-8111-111111111111", path: "org/11111111-1111-4111-8111-111111111111/prototypes/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.webp", width: 800, height: 600 } as const

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("ausente")
  return v
}

describe("applyClientEdits", () => {
  it("aceita troca de textos e telefone", () => {
    const src = must(sectionSource(first))
    const content = JSON.parse(JSON.stringify(src.content)) as Record<string, unknown>
    const key = must(Object.keys(content).find((k) => typeof content[k] === "string" && content[k]))
    content[key] = "Texto novo do cliente"
    let edited = updateSection(base, page.id, first.id, { content })
    edited = { ...edited, business: { ...edited.business, phone: "(85) 98888-1111" } }
    const out = applyClientEdits(base, edited, () => false)
    expect(JSON.stringify(must(sectionSource(must(findSection(out, page.id, first.id)))).content)).toContain("Texto novo do cliente")
    expect(out.business.phone).toBe("(85) 98888-1111")
    expect(out.theme).toEqual(base.theme)
  })

  it("ignora mudança de tema e recusa mudança de estrutura", () => {
    const themed = updateTheme(base, { ...base.theme, colors: { ...base.theme.colors } })
    expect(applyClientEdits(base, themed, () => false).theme).toEqual(base.theme)
    const removed = { ...base, pages: [{ ...page, root: { ...page.root, children: (page.root.children ?? []).slice(1) } }] }
    expect(() => applyClientEdits(base, removed, () => false)).toThrow(ClientEditError)
  })

  it("foto nova só se for enviada para este site", () => {
    const withSlot = (page.root.children ?? []).find((n) => Object.keys(sectionSource(n)?.media?.images ?? {}).length > 0)
    if (!withSlot) return
    const slot = must(Object.keys(must(sectionSource(withSlot)?.media).images)[0])
    const edited = setSectionPhoto(base, page.id, withSlot.id, slot, asset)
    expect(() => applyClientEdits(base, edited, () => false)).toThrow(ClientEditError)
    const out = applyClientEdits(base, edited, (id) => id === asset.assetId)
    expect(must(sectionSource(must(findSection(out, page.id, withSlot.id)))?.media).images[slot]).toEqual(asset)
  })
})
