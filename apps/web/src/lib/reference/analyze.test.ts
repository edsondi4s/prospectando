import { parseVisualReference } from "@leadstudio/site-schema"
import { describe, expect, it } from "vitest"
import { analyzeReference, cssImports, stylesheetUrls } from "./analyze"
import { parseColor } from "./colors"
import { matchFont, primaryFamily } from "./fonts"

const URL_A = new URL("https://www.clinica-exemplo.com.br/")

/** Página no estilo WordPress + Elementor/AOS: clara, laranja, pílulas, foto de fundo. */
const WORDPRESS = `<!doctype html><html lang="pt-BR"><head>
<link rel="stylesheet" href="/wp-content/themes/x/style.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&family=Open+Sans&display=swap">
<link rel="stylesheet" href="/print.css" media="print">
<script src="https://unpkg.com/aos@2.3.1/dist/aos.js"></script>
</head><body>
<header class="site-header"><div class="row"><a class="logo" href="/">Logo</a>
<nav><a href="#sobre">Sobre</a><a href="#servicos">Serviços</a><a href="#contato">Contato</a></nav>
<a class="btn btn-primary" href="#contato">Agendar</a></div></header>
<main>
<section class="hero hero-cover text-center" style="background-image:url(/hero.jpg)"><h1>Cuidando de você</h1><p>Texto</p><a class="btn">Agende</a></section>
<section id="sobre" class="about"><img src="/a.jpg" alt=""><div><h2>Sobre nós</h2><p>Nossa história começa…</p></div></section>
<section id="servicos" class="services"><h2>Serviços</h2>
<div class="card" data-aos="fade-up" data-aos-duration="1000">A</div><div class="card" data-aos="fade-up">B</div><div class="card" data-aos="fade-up">C</div></section>
<section class="gallery"><h2>Galeria</h2><div class="swiper"><img src="1.jpg"><img src="2.jpg"><img src="3.jpg"></div></section>
<section class="faq"><h2>Perguntas frequentes</h2><details><summary>1</summary>a</details><details><summary>2</summary>b</details><details><summary>3</summary>c</details></section>
<section id="contato" class="contact"><h2>Contato</h2><form><input name="n"></form></section>
</main><footer>©</footer></body></html>`

const WORDPRESS_CSS = `
:root { --primary: #e85d04; }
body { background: #ffffff; color: #1f2933; font-family: "Open Sans", Arial, sans-serif; }
h1, h2, h3 { font-family: 'Montserrat', sans-serif; text-transform: uppercase; }
h1 { font-size: clamp(2.5rem, 5vw, 4.5rem); }
p { color: #52606d; }
.site-header { position: fixed; top: 0; background: transparent; }
.btn { background-color: var(--primary); color: #fff; border-radius: 50px; padding: 14px 28px; transition: all .6s ease; }
.btn:hover { transform: translateY(-4px); }
.card { background: #fff7ed; border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,.12); }
.card:hover { transform: translateY(-6px); }
section { padding: 120px 0; }
.about { background: #fafafa; }
`

/** Página no estilo Framer: escura, estilos inline, fonte comercial, vídeo, desfoque na entrada. */
const FRAMER = `<!doctype html><html><head>
<script type="module" src="https://framerusercontent.com/sites/abc/script.mjs"></script>
<style>
:root { --token-bg: rgb(10, 10, 10); --token-accent: oklch(0.88 0.2 125); }
body { background-color: var(--token-bg); color: #fafafa; font-family: "Satoshi", "Satoshi Placeholder", sans-serif; }
.framer-text h1 { font-family: "Clash Display", sans-serif; font-size: 96px; }
.framer-button { background-color: var(--token-accent); border-radius: 999px; transition: transform .25s; }
.framer-card:hover { transform: scale(1.04); }
</style></head><body>
<div id="main" data-framer-hydrate-v2="1">
<nav class="framer-nav" style="position:fixed;justify-content:center"><a href="/">A</a><a class="framer-logo" href="/">Logo</a><a href="/b">B</a></nav>
<div class="framer-root">
<section class="framer-hero"><video autoplay muted loop src="https://framerusercontent.com/v.mp4"></video><h1 style="opacity:0;filter:blur(10px);transform:translateY(20px)">Título</h1></section>
<section class="framer-about"><h2 style="opacity:0;filter:blur(8px)">Sobre</h2><p style="opacity:0;filter:blur(8px)">Texto da empresa e da nossa história.</p></section>
<section class="framer-services"><h2>Serviços</h2><div class="framer-card">1</div><div class="framer-card">2</div><div class="framer-card">3</div></section>
<section class="framer-contact"><h2>Contato</h2><a href="mailto:a@b.c">e-mail</a></section>
</div></div></body></html>`

describe("analyzeReference", () => {
  it("WordPress/AOS: cores, fontes, menu, animações, efeitos e seções", () => {
    const { reference: ref, notes } = analyzeReference({ url: URL_A, html: WORDPRESS, css: [WORDPRESS_CSS] })
    expect(parseVisualReference(ref)).not.toBeNull()
    expect(ref.host).toBe("clinica-exemplo.com.br")
    expect(ref.colors.background).toBe("#ffffff")
    expect(ref.colors.text).toBe("#1f2933")
    expect(ref.colors.primary).toBe("#e85d04")
    expect(ref.colors.mutedText).toBe("#52606d")
    expect(ref.heading).toBe("montserrat")
    expect(ref.body).toBe("open-sans")
    expect(ref.layout.headings).toBe("uppercase")
    expect(ref.scale).toBe("large")
    expect(ref.buttons).toEqual({ shape: "pill", fill: "solid", text: "normal" })
    expect(ref.radius).toBe("lg")
    expect(ref.shadows).toBe("strong")
    expect(ref.spacing).toBe("relaxed")
    expect(ref.plan.hero).toBe("background-center")
    expect(ref.plan.about).toBe("image-left")
    expect(ref.plan.gallery).toBe("carousel")
    // Sem marcador nos rótulos e botões sem ícone: nada de traço nem seta inventados.
    expect(ref.look?.eyebrow).toBe("none")
    expect(ref.look?.buttons).toBe("plain")
    expect(ref.ticker).toBeUndefined()
    expect(ref.plan.faq).toBe("accordion-split")
    expect(ref.plan.contact).toBe("split")
    expect(ref.sections).toEqual({ benefits: false, gallery: true, faq: true })
    expect(ref.motion.entrance).toBe("rise")
    expect(ref.motion.speed).toBe("slow")
    expect(ref.motion.hover).toBe("lift")
    expect(ref.heroVideo).toBe(false)
    expect(notes.join(" ")).toContain("AOS")
    expect(notes.join(" ")).toContain("transparente sobre a abertura")
  })

  it("Framer: fundo escuro, fonte comercial trocada pela parecida, vídeo, desfoque e menu centralizado", () => {
    const { reference: ref, notes } = analyzeReference({ url: new URL("https://studio.exemplo.com"), html: FRAMER, css: [] })
    expect(ref.colors.background).toBe("#0a0a0a")
    expect(ref.colors.text).toBe("#fafafa")
    expect(ref.colors.primary).toMatch(/^#[0-9a-f]{6}$/)
    expect(ref.colors.primary).not.toBe(ref.colors.background)
    expect(ref.body).toBe("manrope")
    expect(ref.heading).toBe("space-grotesk")
    expect(ref.scale).toBe("large")
    expect(ref.heroVideo).toBe(true)
    expect(ref.plan.hero).toBe("video")
    expect(ref.header).toBe("centered")
    // Menu com o mesmo fundo escuro do site (não invertido).
    expect(ref.layout.header).toBe("light")
    expect(ref.motion.entrance).toBe("blur")
    expect(ref.motion.hover).toBe("zoom")
    expect(ref.motion.speed).toBe("fast")
    expect(ref.buttons.shape).toBe("pill")
    expect(ref.sections).toEqual({ benefits: false, gallery: false, faq: false })
    expect(notes.join(" ")).toContain("Satoshi")
    expect(notes.join(" ")).toContain("Framer")
  })

  it("estilo dos elementos: ticker, carrossel, sticky, menu em pílula, cards e botões brutalistas, etiqueta e granulado", () => {
    const html = `<!doctype html><html><body>
<header class="navbar"><a class="logo" href="/">L</a><nav><a href="#a">A</a><a href="#b">B</a><a href="#c">C</a></nav></header>
<main><section class="hero"><span class="eyebrow">Estúdio</span><h1>Título</h1><a class="btn" href="#c">Fale</a></section>
<div class="marquee"><span>Um</span><span>Dois</span></div>
<section id="servicos" class="services"><h2>Serviços</h2><div class="swiper"><div class="card">A</div><div class="card">B</div><div class="card">C</div></div></section>
<section class="faq"><h2>Perguntas frequentes</h2><details><summary>1</summary>a</details><details><summary>2</summary>b</details><details><summary>3</summary>c</details></section>
<div class="noise-overlay"></div></main></body></html>`
    const css = `body{background:#fffdf5;color:#111;font-family:Inter}
.navbar{border-radius:999px;position:fixed;top:16px}
.eyebrow{border-radius:999px;padding:4px 12px}
.card{border:2px solid #111;box-shadow:6px 6px 0 #111}
.btn{background:#ffe94d;box-shadow:4px 4px 0 0 #111}
.sidebar{position:sticky;top:0}
h1{letter-spacing:-0.04em}`
    const { reference: ref } = analyzeReference({ url: URL_A, html, css: [css] })
    expect(ref.header).toBe("floating")
    expect(ref.ticker).toBe("text")
    expect(ref.plan.services).toBe("carousel")
    expect(ref.look).toMatchObject({ eyebrow: "pill", cards: "brutal", buttons: "brutal", titles: "tight", background: "grain" })
    expect(parseVisualReference(ref)).not.toBeNull()
  })

  it("página vazia (montada por JavaScript): devolve uma referência válida com aviso", () => {
    const html = `<html><head><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body><div id="root"></div></body></html>`
    const { reference, warnings } = analyzeReference({ url: URL_A, html, css: [] })
    expect(parseVisualReference(reference)).not.toBeNull()
    expect(warnings[0]).toContain("JavaScript")
  })

  it("nada da referência além de tokens: nenhum texto ou URL da página vai para o resultado", () => {
    const { reference } = analyzeReference({ url: URL_A, html: WORDPRESS, css: [WORDPRESS_CSS] })
    const json = JSON.stringify(reference)
    expect(json).not.toContain("Cuidando")
    expect(json).not.toContain("hero.jpg")
    expect(json).not.toContain("http")
  })
})

describe("folhas de estilo", () => {
  it("lista as folhas da página (sem impressão nem Google Fonts) e os @import", () => {
    expect(stylesheetUrls(WORDPRESS, URL_A).map((u) => u.href)).toEqual(["https://www.clinica-exemplo.com.br/wp-content/themes/x/style.css"])
    expect(cssImports(`@import url("base.css"); @import 'https://cdn.exemplo.com/x.css';`, new URL("https://a.com/css/main.css")).map((u) => u.href)).toEqual([
      "https://a.com/css/base.css",
      "https://cdn.exemplo.com/x.css",
    ])
  })
})

describe("cores e fontes", () => {
  it("lê hex, rgb, hsl e oklch; ignora transparente", () => {
    expect(parseColor("#FFF")).toBe("#ffffff")
    expect(parseColor("rgb(232 93 4)")).toBe("#e85d04")
    expect(parseColor("rgba(0,0,0,.1)")).toBeNull()
    expect(parseColor("hsl(0 0% 100%)")).toBe("#ffffff")
    expect(parseColor("oklch(1 0 0)")).toBe("#ffffff")
    expect(parseColor("oklch(0 0 0)")).toBe("#000000")
    expect(parseColor("transparent")).toBeNull()
  })

  it("usa a mesma fonte quando existe no catálogo e a parecida quando é comercial", () => {
    expect(primaryFamily(`"Inter Placeholder", "Inter", sans-serif`)).toBe("inter")
    expect(matchFont("Playfair Display")).toMatchObject({ id: "playfair-display", exact: true })
    expect(matchFont("gotham")).toMatchObject({ id: "montserrat", exact: false })
    expect(matchFont("canela")).toMatchObject({ id: "fraunces", exact: false })
    expect(matchFont("desconhecida", "Foo, serif")).toMatchObject({ id: "source-serif-4" })
  })
})
