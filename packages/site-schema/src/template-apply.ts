import { enforcePaletteContrast } from "./color"
import type { SiteDocument } from "./document"
import { updateHeader, updateSection, updateTheme } from "./editor"
import { sectionSource, type SectionContent } from "./sections"
import { starterTemplate, type StarterTemplateId } from "./starter-templates"
import type { Layout, Palette, Theme } from "./tokens"

/**
 * Aplica um modelo visual a um site já criado: cores, fontes, raio, respiro,
 * layout, estilo, movimento, botões, menu e o modelo de cada seção. Textos,
 * fotos, vídeo, logotipo e páginas continuam os mesmos. O modelo "essencial"
 * (que depende do segmento) não tem visual próprio e não é aplicável.
 */
export function applyStarterTemplate(doc: SiteDocument, templateId: StarterTemplateId): SiteDocument {
  const template = starterTemplate(templateId)
  const seed = template.seed
  if (!seed || !template.layout) throw new Error("Este modelo não pode ser aplicado a um site existente.")
  const headings: Layout["headings"] = seed.heading === "oswald" ? "uppercase" : "normal"
  const colors = enforcePaletteContrast({ border: "#e2e0db", onPrimary: "#ffffff", onSecondary: seed.colors.text, ...seed.colors } as Palette)
  const theme: Theme = {
    colors,
    typography: { heading: seed.heading, body: seed.body, scale: template.scale },
    radius: seed.radius,
    spacing: seed.spacing ?? "normal",
    shadows: seed.shadows,
    layout: { ...template.layout, headings },
    ...("motion" in template && template.motion ? { motion: template.motion } : {}),
    ...("buttons" in template && template.buttons ? { buttons: template.buttons } : {}),
    ...("look" in template && template.look ? { look: template.look } : {}),
    ...(doc.theme.loader ? { loader: doc.theme.loader } : {}),
  }
  let next = updateTheme(doc, theme)

  const header = next.globals.header
  if (header.type === "header") next = updateHeader(next, { ...header.props, variant: ("header" in template && template.header) || "classic" })

  const plan = template.plan
  if (!plan) return next
  for (const page of next.pages) {
    for (const node of page.root.children ?? []) {
      const src = sectionSource(node)
      if (!src) continue
      const images = src.media?.images ?? {}
      let variant: string | undefined
      switch (src.kind) {
        case "hero": {
          const c = src.content as SectionContent<"hero">
          variant = plan.heroVideo && src.media?.heroVideo ? "video" : images[c.imageDescription] ? plan.hero[0] : plan.hero[1]
          break
        }
        case "about": {
          const c = src.content as SectionContent<"about">
          variant = images[c.imageDescription] ? plan.about[0] : plan.about[1]
          break
        }
        case "cta":
          variant = src.media?.ctaImage ? plan.cta[0] : plan.cta[1]
          break
        case "services":
        case "benefits":
        case "gallery":
        case "faq":
        case "contact":
          variant = plan[src.kind]
          break
        case "ticker":
          variant = "ticker" in template ? template.ticker : undefined
          break
      }
      if (variant && variant !== src.variant) next = updateSection(next, page.id, node.id, { variant: variant as never })
    }
  }
  return next
}
