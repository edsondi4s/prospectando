import { describe, expect, it } from "vitest"
import { loaderSchema, normalizeSvgColor, svgLogoSchema, svgToLogo, type SvgElementLike } from "./loader"
import { themeSchema } from "./tokens"

/** Elemento falso (a conversão só usa tagName, atributos, filhos e texto). */
function el(tagName: string, attrs: Record<string, string> = {}, children: SvgElementLike[] = [], text = ""): SvgElementLike {
  return { tagName, getAttribute: (n) => attrs[n] ?? null, children, textContent: text }
}

describe("svgToLogo", () => {
  it("achata grupos, herda cor e transformação e lê classes do <style>", () => {
    const svg = el("svg", { viewBox: "0 0 100 50" }, [
      el("style", {}, [], ".cls-1{fill:#C8000F;} .cls-2 { stroke: rgb(0, 0, 255); stroke-width: 2 }"),
      el("g", { transform: "translate(10 5)", fill: "#abc" }, [
        el("path", { d: "M0 0 L10 10 Z" }),
        el("circle", { class: "cls-1", cx: "5", cy: "5", r: "4" }),
      ]),
      el("line", { class: "cls-2", x1: "0", y1: "0", x2: "10", y2: "0" }),
    ])
    const r = svgToLogo(svg)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.logo.viewBox).toEqual([0, 0, 100, 50])
    expect(r.logo.shapes).toEqual([
      { t: "path", d: "M0 0 L10 10 Z", fill: "#aabbcc", transform: "translate(10 5)" },
      { t: "circle", cx: 5, cy: 5, r: 4, fill: "#c8000f", transform: "translate(10 5)" },
      { t: "line", x1: 0, y1: 0, x2: 10, y2: 0, stroke: "#0000ff", strokeWidth: 2 },
    ])
  })

  it("descarta scripts, imagens, textos e eventos e avisa", () => {
    const svg = el("svg", { width: "40", height: "40", onload: "alert(1)" }, [
      el("script", {}, [], "alert(1)"),
      el("image", { href: "https://evil.example/x.png" }),
      el("text", {}, [], "Marca"),
      el("foreignObject"),
      el("rect", { x: "0", y: "0", width: "10", height: "10", onclick: "alert(1)", fill: "url(#grad)" }),
    ])
    const r = svgToLogo(svg)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.logo.shapes).toEqual([{ t: "rect", x: 0, y: 0, width: 10, height: 10, fill: "currentColor" }])
    expect(JSON.stringify(r.logo)).not.toMatch(/alert|evil|onclick|onload/)
    expect(r.dropped.join(" ")).toMatch(/scripts/)
    expect(r.dropped.join(" ")).toMatch(/imagens/)
    expect(r.dropped.join(" ")).toMatch(/textos/)
  })

  it("recusa caminho com conteúdo estranho, SVG sem formas e sem tamanho", () => {
    const bad = svgToLogo(el("svg", { viewBox: "0 0 10 10" }, [el("path", { d: "M0 0 javascript:alert(1)" })]))
    expect(bad.ok).toBe(false)
    expect(svgToLogo(el("svg", {}, [el("path", { d: "M0 0 L1 1" })])).ok).toBe(false)
    expect(svgToLogo(el("div", { viewBox: "0 0 10 10" }, [el("path", { d: "M0 0 L1 1" })])).ok).toBe(false)
  })

  it("limita o número de formas", () => {
    const many = Array.from({ length: 401 }, () => el("circle", { cx: "1", cy: "1", r: "1" }))
    const r = svgToLogo(el("svg", { viewBox: "0 0 10 10" }, many))
    expect(r.ok).toBe(false)
  })

  it("normaliza cores", () => {
    expect(normalizeSvgColor("#FFF")).toBe("#ffffff")
    expect(normalizeSvgColor("rgba(255, 0, 0, 0.5)")).toBe("#ff000080")
    expect(normalizeSvgColor("white")).toBe("#ffffff")
    expect(normalizeSvgColor("transparent")).toBe("none")
    expect(normalizeSvgColor("expression(alert(1))")).toBeUndefined()
  })
})

describe("schema da tela de carregamento", () => {
  it("o schema recusa atributos fora da lista e transformações estranhas", () => {
    expect(svgLogoSchema.safeParse({ viewBox: [0, 0, 10, 10], shapes: [{ t: "path", d: "M0 0", onclick: "x" }] }).success).toBe(false)
    expect(svgLogoSchema.safeParse({ viewBox: [0, 0, 10, 10], shapes: [{ t: "path", d: "M0 0", transform: "url(#x)" }] }).success).toBe(false)
    expect(svgLogoSchema.safeParse({ viewBox: [0, 0, 10, 10], shapes: [{ t: "path", d: "M0 0", fill: "red;x" }] }).success).toBe(false)
    expect(svgLogoSchema.safeParse({ viewBox: [0, 0, 10, 10], shapes: [{ t: "path", d: "M0 0", transform: "rotate(45 5 5) scale(2)" }] }).success).toBe(true)
  })

  it("tema aceita a tela de carregamento e o liquid glass (opcionais)", () => {
    const loader = { enabled: true, indicator: "bar", logoAnimation: "draw", exit: "split", background: "primary" }
    expect(loaderSchema.safeParse(loader).success).toBe(true)
    expect(loaderSchema.safeParse({ ...loader, exit: "explode" }).success).toBe(false)
    const theme = themeSchema.shape.look.unwrap()
    expect(theme.safeParse({ eyebrow: "line", cards: "theme", buttons: "classic", titles: "normal", background: "plain", scroll: "none", progress: "none" }).success).toBe(true)
    expect(theme.safeParse({ eyebrow: "line", cards: "theme", buttons: "classic", titles: "normal", background: "plain", scroll: "none", progress: "none", glass: "liquid" }).success).toBe(true)
  })
})
