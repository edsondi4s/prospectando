import type { SiteDocument, SitePage } from "./document"
import type { AssetImage, HeroVideo, MediaLibrary, Photo } from "./media"
import { PROPS_SCHEMAS, walk, type PropsOf, type SiteNode } from "./node"
import {
  type FooterTone,
  composeContextFor,
  composeSection,
  defaultIdFactory,
  defaultVariant,
  footerContact,
  footerStyle,
  headerStyle,
  recomposeSection,
  resolveCta,
  sectionSource,
  type ComposeContext,
  type SectionContent,
  type SectionKind,
  type SectionOptions,
  type SectionSource,
} from "./sections"
import type { Theme } from "./tokens"

/**
 * Operações do editor sobre o SiteDocument. Todas são puras: recebem o
 * documento e devolvem um novo (o editor guarda o histórico para desfazer).
 * Seções com origem (`props.source`) são remontadas a partir dela; seções
 * antigas, sem origem, são editadas elemento a elemento.
 */

type Doc = SiteDocument

const sectionsOf = (page: SitePage): SiteNode[] => page.root.children ?? []

function withSections(page: SitePage, sections: SiteNode[]): SitePage {
  return { ...page, root: { ...page.root, children: sections } as SiteNode }
}

function mapPage(doc: Doc, pageId: string, fn: (page: SitePage) => SitePage): Doc {
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? fn(p) : p)) }
}

function ctxFor(doc: Doc, newId?: () => string): ComposeContext {
  return composeContextFor(doc, newId ?? defaultIdFactory())
}

/** A seção contém o H1 da página? */
function hasH1(node: SiteNode): boolean {
  let found = false
  walk(node, (n) => {
    if (n.type === "heading" && n.props.level === 1) found = true
  })
  return found
}

/**
 * Garante um único H1 por página: o título da primeira seção. Seções com
 * origem são remontadas quando o nível muda; nas demais, o título é ajustado.
 */
export function normalizePage(doc: Doc, page: SitePage, ctx = ctxFor(doc)): SitePage {
  // O H1 fica na primeira seção com título (a faixa animada não tem título).
  const list = sectionsOf(page)
  const first = Math.max(0, list.findIndex((s) => sectionSource(s)?.kind !== "ticker"))
  const sections = list.map((section, i) => {
    const wantH1 = i === first
    if (hasH1(section) === wantH1) return section
    if (sectionSource(section)) return recomposeSection(section, ctx, wantH1)
    return retitle(section, wantH1)
  })
  return withSections(page, sections)
}

/** Seção sem origem: promove o primeiro título a H1 ou rebaixa H1 para H2. */
function retitle(section: SiteNode, wantH1: boolean): SiteNode {
  let done = false
  const visit = (n: SiteNode): SiteNode => {
    if (n.type === "heading") {
      if (!wantH1 && n.props.level === 1) return { ...n, props: { ...n.props, level: 2 } }
      if (wantH1 && !done && n.props.level <= 2) {
        done = true
        return { ...n, props: { ...n.props, level: 1 } }
      }
    }
    return n.children ? ({ ...n, children: n.children.map(visit) } as SiteNode) : n
  }
  return visit(section)
}

export function findSection(doc: Doc, pageId: string, sectionId: string): SiteNode | null {
  const page = doc.pages.find((p) => p.id === pageId)
  return page ? (sectionsOf(page).find((s) => s.id === sectionId) ?? null) : null
}

export function moveSection(doc: Doc, pageId: string, sectionId: string, delta: -1 | 1): Doc {
  return mapPage(doc, pageId, (page) => {
    const list = [...sectionsOf(page)]
    const i = list.findIndex((s) => s.id === sectionId)
    const j = i + delta
    if (i < 0 || j < 0 || j >= list.length) return page
    const [item] = list.splice(i, 1)
    if (item) list.splice(j, 0, item)
    return normalizePage(doc, withSections(page, list))
  })
}

/** Move para uma posição exata (arrastar e soltar). */
export function moveSectionTo(doc: Doc, pageId: string, sectionId: string, index: number): Doc {
  return mapPage(doc, pageId, (page) => {
    const list = [...sectionsOf(page)]
    const i = list.findIndex((s) => s.id === sectionId)
    if (i < 0) return page
    const [item] = list.splice(i, 1)
    if (item) list.splice(Math.max(0, Math.min(index, list.length)), 0, item)
    return normalizePage(doc, withSections(page, list))
  })
}

export function removeSection(doc: Doc, pageId: string, sectionId: string): Doc {
  return mapPage(doc, pageId, (page) => {
    const list = sectionsOf(page).filter((s) => s.id !== sectionId)
    if (list.length === 0) return page // a página precisa de ao menos uma seção
    return normalizePage(doc, withSections(page, list))
  })
}

/** Cópia profunda com ids novos (seções sem origem). */
function cloneWithIds(node: SiteNode, newId: () => string): SiteNode {
  return { ...node, id: newId(), ...(node.children ? { children: node.children.map((c) => cloneWithIds(c, newId)) } : {}) } as SiteNode
}

export function duplicateSection(doc: Doc, pageId: string, sectionId: string, newId = defaultIdFactory()): Doc {
  return mapPage(doc, pageId, (page) => {
    const list = [...sectionsOf(page)]
    const i = list.findIndex((s) => s.id === sectionId)
    const original = list[i]
    if (!original) return page
    const ctx = ctxFor(doc, newId)
    const copy = sectionSource(original) ? { ...recomposeSection(original, ctx, false), id: newId() } : cloneWithIds(original, newId)
    list.splice(i + 1, 0, copy as SiteNode)
    return normalizePage(doc, withSections(page, list), ctx)
  })
}

/** Texto inicial de uma seção nova (o usuário edita em seguida). Sem fatos inventados. */
export function defaultSectionContent(kind: SectionKind, business: Doc["business"]): SectionContent<SectionKind> {
  const name = business.name
  switch (kind) {
    case "hero":
      return {
        eyebrow: business.city ?? "",
        headline: name.slice(0, 90),
        subheadline: "Conte em uma frase o que você oferece e para quem. Este texto pode ser editado no painel ao lado.",
        primaryCta: { label: "Fale conosco", target: "contact" },
        imageDescription: `Foto de ${name}`.slice(0, 200),
      }
    case "about":
      return {
        heading: `Sobre a ${name}`.slice(0, 80),
        paragraphs: ["Apresente a história do negócio, o jeito de trabalhar e o que o diferencia."],
        highlights: [],
        imageDescription: `Ambiente de ${name}`.slice(0, 200),
      }
    case "services":
      return {
        heading: "Serviços",
        intro: "",
        items: [
          { title: "Serviço principal", description: "Descreva o serviço e para quem ele é indicado.", icon: "check" },
          { title: "Outro serviço", description: "Descreva o serviço e o que está incluído.", icon: "star" },
          { title: "Mais um serviço", description: "Descreva o serviço e como contratar.", icon: "sparkles" },
        ],
      }
    case "benefits":
      return {
        heading: "Por que escolher",
        intro: "",
        items: [
          { title: "Atendimento próximo", description: "Explique como é o atendimento.", icon: "users" },
          { title: "Qualidade", description: "Explique o cuidado com cada trabalho.", icon: "award" },
          { title: "Agilidade", description: "Explique prazos e disponibilidade.", icon: "clock" },
        ],
      }
    case "gallery":
      return {
        heading: "Galeria",
        images: [1, 2, 3].map((i) => ({ description: `Foto ${String(i)} de ${name}`.slice(0, 200) })),
      }
    case "faq":
      return {
        heading: "Perguntas frequentes",
        items: [
          { question: "Como faço para agendar?", answer: "Explique a forma de contato e o prazo de resposta." },
          { question: "Quais formas de pagamento?", answer: "Liste as formas de pagamento aceitas." },
        ],
      }
    case "cta":
      return { headline: "Vamos conversar?", text: "Convide o visitante a entrar em contato.", cta: { label: "Fale conosco", target: "contact" } }
    case "contact":
      return { heading: "Contato", text: "Fale com a gente pelos canais abaixo.", showForm: false }
    case "ticker":
      return { items: [name.slice(0, 40), ...(business.city ? [business.city.slice(0, 40)] : []), "Atendimento próximo", "Fale com a gente"] }
    case "catalog":
      return {
        heading: "Produtos e serviços",
        intro: "",
        orderLabel: "",
        items: [1, 2, 3].map((i) => ({
          name: `Item ${String(i)}`,
          category: "",
          summary: "Descreva em uma frase o que está incluído.",
          description: "",
          price: "",
          imageDescription: `Foto do item ${String(i)} de ${name}`.slice(0, 200),
        })),
      }
  }
}

export function insertSection(
  doc: Doc,
  pageId: string,
  index: number,
  kind: SectionKind,
  options: { variant?: string; content?: SectionContent<SectionKind>; newId?: () => string } = {},
): { doc: Doc; sectionId: string | null } {
  const newId = options.newId ?? defaultIdFactory()
  const ctx = ctxFor(doc, newId)
  let sectionId: string | null = null
  const next = mapPage(doc, pageId, (page) => {
    const list = [...sectionsOf(page)]
    const at = Math.max(0, Math.min(index, list.length))
    const node = composeSection(kind, options.content ?? defaultSectionContent(kind, doc.business), ctx, at === 0, {
      variant: options.variant ?? defaultVariant(kind, doc.theme.layout),
    })
    sectionId = node.id
    list.splice(at, 0, node)
    return normalizePage(doc, withSections(page, list), ctx)
  })
  return { doc: next, sectionId }
}

/** Descrições de imagem do conteúdo, em ordem (chaves da biblioteca de fotos). */
function imageSlots(kind: SectionKind, content: unknown): string[] {
  const c = content as Record<string, unknown>
  if (kind === "hero" || kind === "about") {
    const main = typeof c.imageDescription === "string" ? [c.imageDescription] : []
    const slides = kind === "hero" && Array.isArray(c.slides) ? c.slides.filter((d): d is string => typeof d === "string") : []
    return [...main, ...slides]
  }
  if (kind === "gallery" && Array.isArray(c.images)) {
    return (c.images as { description?: unknown }[]).map((i) => (typeof i.description === "string" ? i.description : ""))
  }
  if (kind === "catalog" && Array.isArray(c.items)) {
    return (c.items as { imageDescription?: unknown }[]).map((i) => (typeof i.imageDescription === "string" ? i.imageDescription : ""))
  }
  return []
}

/** Ao editar a descrição de uma imagem, a foto escolhida acompanha a nova descrição. */
export function remapMedia(kind: SectionKind, before: unknown, after: unknown, media: MediaLibrary | undefined): MediaLibrary | undefined {
  if (!media) return media
  const oldSlots = imageSlots(kind, before)
  const newSlots = imageSlots(kind, after)
  const images: Record<string, Photo> = {}
  newSlots.forEach((desc, i) => {
    const photo = media.images[desc] ?? (oldSlots[i] !== undefined ? media.images[oldSlots[i]] : undefined)
    if (photo && desc) images[desc] = photo
  })
  return { ...media, images }
}

export interface SectionPatch {
  variant?: string | undefined
  content?: unknown
  media?: MediaLibrary | undefined
  options?: SectionOptions | undefined
}

/**
 * Altera conteúdo, modelo, fotos ou ajustes de uma seção com origem e a
 * remonta. O conteúdo é validado pelo schema do tipo (lança em caso de erro).
 */
export function updateSection(doc: Doc, pageId: string, sectionId: string, patch: SectionPatch): Doc {
  const ctx = ctxFor(doc)
  return mapPage(doc, pageId, (page) => {
    const list = sectionsOf(page)
    const i = list.findIndex((s) => s.id === sectionId)
    const node = list[i]
    const src = node ? sectionSource(node) : null
    if (!node || !src) return page
    const content = patch.content ?? src.content
    const media = "media" in patch ? patch.media : patch.content !== undefined ? remapMedia(src.kind, src.content, content, src.media) : src.media
    const next: Partial<SectionSource> = {
      variant: patch.variant ?? src.variant,
      content,
      media,
      options: patch.options ?? src.options,
    }
    const rebuilt = recomposeSection(node, ctx, i === 0, next)
    return withSections(page, list.map((s) => (s.id === sectionId ? rebuilt : s)))
  })
}

/** Troca (ou remove, com `photo` null) a foto de uma descrição da seção. */
export function setSectionPhoto(doc: Doc, pageId: string, sectionId: string, slot: string, photo: Photo | null): Doc {
  const node = findSection(doc, pageId, sectionId)
  const src = node ? sectionSource(node) : null
  if (!src) return doc
  const images = { ...(src.media?.images ?? {}) }
  if (photo) images[slot] = photo
  else Reflect.deleteProperty(images, slot)
  return updateSection(doc, pageId, sectionId, { media: { ...(src.media ?? {}), images } })
}

/**
 * Abertura em carrossel sem fotos extras: usa as fotos das outras seções da
 * página (sobre, galeria…) como slides. Não muda nada se já houver slides.
 */
export function fillHeroSlides(doc: Doc, pageId: string, sectionId: string, max = 3): Doc {
  const page = doc.pages.find((p) => p.id === pageId)
  const node = findSection(doc, pageId, sectionId)
  const src = node ? sectionSource(node) : null
  if (!page || !src || src.kind !== "hero") return doc
  const content = src.content as SectionContent<"hero">
  if ((content.slides ?? []).length > 0) return doc
  const main = src.media?.images[content.imageDescription]
  const key = (p: Photo) => (p.kind === "stock" ? p.url : p.path)
  const seen = new Set(main ? [key(main)] : [])
  const picked: [string, Photo][] = []
  for (const section of sectionsOf(page)) {
    if (section.id === sectionId) continue
    for (const [desc, photo] of Object.entries(sectionSource(section)?.media?.images ?? {})) {
      if (picked.length >= max || seen.has(key(photo)) || desc === content.imageDescription || desc.length > 200) continue
      seen.add(key(photo))
      picked.push([desc, photo])
    }
  }
  if (picked.length === 0) return doc
  const images = { ...(src.media?.images ?? {}), ...Object.fromEntries(picked) }
  return updateSection(doc, pageId, sectionId, {
    content: { ...content, slides: picked.map(([d]) => d) },
    media: { ...(src.media ?? {}), images },
  })
}

/** Foto de fundo da chamada para ação ou vídeo da abertura. */
export function setSectionMediaExtra(
  doc: Doc,
  pageId: string,
  sectionId: string,
  patch: { ctaImage?: Photo | null; heroVideo?: HeroVideo | null },
): Doc {
  const node = findSection(doc, pageId, sectionId)
  const src = node ? sectionSource(node) : null
  if (!src) return doc
  const media: MediaLibrary = { images: {}, ...(src.media ?? {}) }
  if (patch.ctaImage === null) Reflect.deleteProperty(media, "ctaImage")
  else if (patch.ctaImage) media.ctaImage = patch.ctaImage
  if (patch.heroVideo === null) Reflect.deleteProperty(media, "heroVideo")
  else if (patch.heroVideo) media.heroVideo = patch.heroVideo
  return updateSection(doc, pageId, sectionId, { media })
}

/** Remonta todas as seções com origem (após mudar tema, layout ou dados do negócio). */
export function recomposeAll(doc: Doc): Doc {
  const ctx = ctxFor(doc)
  return {
    ...doc,
    pages: doc.pages.map((page) =>
      withSections(page, sectionsOf(page).map((s, i) => recomposeSection(s, ctx, i === 0))),
    ),
  }
}

/** Novo tema: cores/fontes mudam via CSS; layout, respiro e sombras remontam as seções. */
export function updateTheme(doc: Doc, theme: Theme): Doc {
  const layoutChanged =
    JSON.stringify(theme.layout) !== JSON.stringify(doc.theme.layout) ||
    theme.spacing !== doc.theme.spacing ||
    theme.shadows !== doc.theme.shadows
  const next: Doc = { ...doc, theme }
  const header = next.globals.header
  const withHeader: Doc =
    theme.layout && header.type === "header"
      ? { ...next, globals: { ...next.globals, header: { ...header, style: { ...header.style, base: headerStyle(theme.layout.header) } } as SiteNode } }
      : next
  return layoutChanged ? recomposeAll(withHeader) : withHeader
}

export function updateHeader(doc: Doc, props: PropsOf<"header">): Doc {
  const parsed = PROPS_SCHEMAS.header.parse(props)
  return { ...doc, globals: { ...doc.globals, header: { ...doc.globals.header, props: parsed } as SiteNode } }
}

export function updateFooter(doc: Doc, props: PropsOf<"footer">): Doc {
  const parsed = PROPS_SCHEMAS.footer.parse(props)
  return { ...doc, globals: { ...doc.globals, footer: { ...doc.globals.footer, props: parsed } as SiteNode } }
}

/** Logotipo no cabeçalho e no rodapé (`inFooter: false` mantém só no cabeçalho). null remove. */
export function setLogo(doc: Doc, logo: AssetImage | null, inFooter = true): Doc {
  let next = doc
  const header = next.globals.header
  if (header.type === "header") {
    const props = { ...header.props }
    if (logo) props.logo = logo
    else Reflect.deleteProperty(props, "logo")
    next = updateHeader(next, props)
  }
  const footer = next.globals.footer
  if (footer.type === "footer") {
    const props = { ...footer.props }
    if (logo && inFooter) props.logo = logo
    else Reflect.deleteProperty(props, "logo")
    next = updateFooter(next, props)
  }
  return next
}

/** Cor do rodapé (contraste, suave ou cor da marca). */
export function setFooterTone(doc: Doc, tone: FooterTone): Doc {
  const footer = doc.globals.footer
  if (footer.type !== "footer") return doc
  return { ...doc, globals: { ...doc.globals, footer: { ...footer, style: { ...footer.style, base: footerStyle(tone) } } as SiteNode } }
}

/**
 * Dados do negócio (nome, telefone, e-mail, endereço): remonta seções
 * (contatos, CTAs), atualiza os contatos do rodapé e o link de WhatsApp/telefone
 * do botão do cabeçalho.
 */
export function updateBusiness(doc: Doc, business: Doc["business"]): Doc {
  const next = recomposeAll({ ...doc, business })
  const ctx = ctxFor(next)
  const { header, footer } = next.globals
  const newHeader =
    header.type === "header" && header.props.cta && /^(https:\/\/wa\.me\/|tel:)/.test(header.props.cta.href)
      ? ({ ...header, props: { ...header.props, cta: { ...header.props.cta, href: resolveCta(header.props.cta.href.startsWith("tel:") ? "phone" : "whatsapp", ctx) } } } as SiteNode)
      : header
  const newFooter = footer.type === "footer" ? ({ ...footer, props: { ...footer.props, contact: footerContact(business) } } as SiteNode) : footer
  return { ...next, globals: { header: newHeader, footer: newFooter } }
}

export function updatePage(doc: Doc, pageId: string, patch: Partial<Pick<SitePage, "title" | "path" | "seo">>): Doc {
  return mapPage(doc, pageId, (page) => ({ ...page, ...patch, ...(page.path === "/" ? { path: "/" } : {}) }))
}

export function addPage(doc: Doc, input: { title: string; path: string }, newId = defaultIdFactory()): { doc: Doc; pageId: string } {
  const pageId = `p${newId()}`.slice(0, 40)
  const withPage: Doc = {
    ...doc,
    pages: [
      ...doc.pages,
      {
        id: pageId,
        path: input.path,
        title: input.title,
        seo: { title: `${input.title} | ${doc.business.name}`.slice(0, 70), description: "" },
        root: { id: newId(), type: "page", props: {}, children: [] },
      },
    ],
  }
  const ctx = ctxFor(withPage, newId)
  const hero = composeSection("hero", { ...(defaultSectionContent("hero", doc.business) as SectionContent<"hero">), headline: input.title.slice(0, 90) }, ctx, true, {
    variant: "minimal",
  })
  const done = mapPage(withPage, pageId, (page) => withSections(page, [hero]))
  // Link no menu, se couber.
  const header = done.globals.header
  if (header.type === "header" && header.props.links.length < 7 && !header.props.links.some((l) => l.href === input.path)) {
    return { doc: updateHeader(done, { ...header.props, links: [...header.props.links, { label: input.title.slice(0, 60), href: input.path }] }), pageId }
  }
  return { doc: done, pageId }
}

export function removePage(doc: Doc, pageId: string): Doc {
  const page = doc.pages.find((p) => p.id === pageId)
  if (!page || page.path === "/") return doc
  const next = { ...doc, pages: doc.pages.filter((p) => p.id !== pageId) }
  const header = next.globals.header
  if (header.type === "header") {
    return updateHeader(next, { ...header.props, links: header.props.links.filter((l) => l.href !== page.path) })
  }
  return next
}

// ---------------------------------------------------------------------------
// Edição elemento a elemento (seções antigas, sem origem)
// ---------------------------------------------------------------------------

export interface EditableElement {
  nodeId: string
  type: "heading" | "text" | "button" | "image" | "list"
  label: string
}

/** Elementos editáveis de uma seção sem origem, na ordem em que aparecem. */
export function editableElements(section: SiteNode): EditableElement[] {
  const out: EditableElement[] = []
  walk(section, (n) => {
    if (n.type === "heading") out.push({ nodeId: n.id, type: "heading", label: `Título (H${String(n.props.level)})` })
    else if (n.type === "text") out.push({ nodeId: n.id, type: "text", label: n.props.variant === "eyebrow" ? "Rótulo" : "Texto" })
    else if (n.type === "button") out.push({ nodeId: n.id, type: "button", label: "Botão" })
    else if (n.type === "image") out.push({ nodeId: n.id, type: "image", label: "Imagem" })
    else if (n.type === "list") out.push({ nodeId: n.id, type: "list", label: "Lista" })
  })
  return out
}

export function findNode(doc: Doc, nodeId: string): SiteNode | null {
  let found: SiteNode | null = null
  const roots = [doc.globals.header, doc.globals.footer, ...doc.pages.map((p) => p.root)]
  for (const root of roots) {
    walk(root, (n) => {
      if (!found && n.id === nodeId) found = n
    })
    if (found) return found
  }
  return null
}

/** Substitui as props de um elemento (validadas pelo tipo). Lança se forem inválidas. */
export function updateNodeProps<T extends SiteNode["type"]>(doc: Doc, nodeId: string, type: T, props: PropsOf<T>): Doc {
  const parsed = PROPS_SCHEMAS[type].parse(props) as PropsOf<T>
  const visit = (n: SiteNode): SiteNode => {
    if (n.id === nodeId && n.type === type) return { ...n, props: parsed } as SiteNode
    return n.children ? ({ ...n, children: n.children.map(visit) } as SiteNode) : n
  }
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, root: visit(p.root) })) }
}

/** Ajustes de fundo/visibilidade em seção sem origem (aplicados direto no estilo). */
export function updateLegacySectionStyle(doc: Doc, pageId: string, sectionId: string, options: SectionOptions): Doc {
  return mapPage(doc, pageId, (page) =>
    withSections(
      page,
      sectionsOf(page).map((s) => {
        if (s.id !== sectionId) return s
        const style = { base: { ...(s.style?.base ?? {}) }, ...(s.style?.md ? { md: { ...s.style.md } } : {}), ...(s.style?.lg ? { lg: { ...s.style.lg } } : {}) }
        if (options.background) style.base.background = options.background
        style.base.hidden = Boolean(options.hideOnMobile)
        style.md = { ...(style.md ?? {}), hidden: Boolean(options.hideOnMobile) }
        style.lg = { ...(style.lg ?? {}), hidden: Boolean(options.hideOnDesktop) }
        return { ...s, style } as SiteNode
      }),
    ),
  )
}
