import { FONT_CATALOG, type FontId, type StarterTemplate } from "@leadstudio/site-schema"
import { cn } from "@leadstudio/ui/cn"
// Fontes auto-hospedadas do catálogo, para a miniatura mostrar a tipografia real.
import "@/components/prototypes/site-fonts"

const FALLBACK = { sans: "ui-sans-serif, system-ui, sans-serif", serif: "ui-serif, Georgia, serif", display: "ui-sans-serif, system-ui, sans-serif" }
const font = (id: FontId) => `"${FONT_CATALOG[id].label}", ${FALLBACK[FONT_CATALOG[id].category]}`
const CARD_RADIUS = { none: "0px", sm: "3px", md: "5px", lg: "9px", full: "12px" } as const
const BUTTON_RADIUS = { none: "0px", sm: "3px", md: "5px", lg: "7px", full: "9999px" } as const
const SHADOW = { none: "none", soft: "0 1px 2px rgb(0 0 0 / .06), 0 3px 8px rgb(0 0 0 / .06)", strong: "0 2px 4px rgb(0 0 0 / .08), 0 8px 20px rgb(0 0 0 / .16)" } as const

/** Cores neutras para a miniatura do modelo essencial (a paleta real vem do segmento). */
const SEGMENT_SAMPLE = {
  colors: { background: "#ffffff", surface: "#f6f6f4", text: "#1c1c1c", mutedText: "#55534e", primary: "#7a3e12", onPrimary: "#ffffff", secondary: "#f1e4d3", accent: "#b4651f", border: "#e2e0db" },
  heading: "lora" as FontId,
  body: "nunito" as FontId,
  radius: "md" as const,
  shadows: "soft" as const,
}

/** Miniatura estilizada do modelo: cabeçalho, abertura e cards com os tokens reais. */
export function TemplateThumb({ template }: { template: StarterTemplate }) {
  const seed = template.seed ?? SEGMENT_SAMPLE
  const c = { border: "#e2e0db", onPrimary: "#ffffff", ...seed.colors }
  const hero = template.plan?.hero[0] ?? "split"
  const onMedia = hero === "immersive" || hero === "background-center" || hero === "showcase" || hero === "slider"
  const panel = hero === "panel"
  const centered = hero === "background-center" || hero === "centered"
  const brandHeader = template.layout?.header === "brand"
  const cards = template.layout?.cards ?? "elevated"
  const photo = `linear-gradient(135deg, ${c.accent} 0%, ${c.secondary} 55%, ${c.surface} 100%)`
  const heroText = (light: boolean) => (
    <div className={cn("grid gap-1.5", centered && "justify-items-center text-center")}>
      <span className="block h-1 w-8 rounded-full" style={{ background: light ? "rgb(255 255 255 / .7)" : c.primary }} />
      <span className="text-[13px] leading-[1.1] font-semibold" style={{ fontFamily: font(seed.heading), color: light ? "#ffffff" : panel ? c.onPrimary : c.text }}>
        Seu negócio em destaque
      </span>
      <span className="block h-1 w-20 rounded-full opacity-50" style={{ background: light || panel ? "#ffffff" : c.mutedText }} />
      <span
        className="mt-0.5 inline-block w-fit px-2 py-[3px] text-[8px] font-medium"
        style={{ background: panel ? c.onPrimary : c.primary, color: panel ? c.primary : c.onPrimary, borderRadius: BUTTON_RADIUS[seed.radius], fontFamily: font(seed.body) }}
      >
        Fale conosco
      </span>
    </div>
  )

  return (
    <div aria-hidden className="pointer-events-none overflow-hidden rounded-md border" style={{ background: c.background, color: c.text, fontFamily: font(seed.body) }}>
      <div className="flex items-center justify-between px-2.5 py-1.5" style={{ background: brandHeader ? c.primary : c.background, borderBottom: `1px solid ${c.border}` }}>
        <span className="text-[9px] font-bold" style={{ fontFamily: font(seed.heading), color: brandHeader ? c.onPrimary : c.text }}>
          Marca
        </span>
        <span className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="block h-1 w-4 rounded-full opacity-60" style={{ background: brandHeader ? c.onPrimary : c.mutedText }} />
          ))}
        </span>
      </div>
      {onMedia ? (
        <div className="relative grid h-[74px] items-center px-3" style={{ background: `linear-gradient(0deg, rgb(0 0 0 / .55), rgb(0 0 0 / .25)), ${photo}` }}>
          {heroText(true)}
        </div>
      ) : panel ? (
        <div className="grid h-[74px] grid-cols-2">
          <div className="grid items-center px-3" style={{ background: c.primary }}>
            {heroText(false)}
          </div>
          <div style={{ background: photo }} />
        </div>
      ) : (
        <div className="grid h-[74px] grid-cols-[1.2fr_1fr] items-center gap-2 px-3">
          {heroText(false)}
          <div className="h-[54px]" style={{ background: photo, borderRadius: CARD_RADIUS[seed.radius], boxShadow: SHADOW[seed.shadows] }} />
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5 px-3 pt-2 pb-3" style={{ background: c.surface }}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="grid gap-1 p-1.5"
            style={{
              background: cards === "filled" ? c.primary : c.background,
              border: cards === "bordered" ? `1px solid ${c.border}` : "1px solid transparent",
              borderRadius: CARD_RADIUS[seed.radius],
              boxShadow: cards === "elevated" ? SHADOW[seed.shadows] : "none",
            }}
          >
            <span className="block size-2 rounded-full" style={{ background: c.accent }} />
            <span className="block h-1 w-full rounded-full opacity-70" style={{ background: c.text }} />
            <span className="block h-1 w-2/3 rounded-full opacity-40" style={{ background: c.mutedText }} />
          </div>
        ))}
      </div>
    </div>
  )
}
