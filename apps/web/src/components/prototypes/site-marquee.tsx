import type * as React from "react"

/**
 * Faixa em movimento contínuo (ticker/marquee) só com CSS: a lista aparece
 * duas vezes lado a lado e desliza metade da largura, em loop. Para ao passar
 * o mouse; com movimento reduzido fica parada (ver globals.css).
 */
const SEPARATOR = { dot: "●", star: "✦", slash: "/", none: null } as const

export function SiteMarquee({
  items,
  look = "text",
  speed = "normal",
  separator = "dot",
  reverse = false,
}: {
  items: string[]
  look?: "text" | "outline" | "pill" | "hatch" | undefined
  speed?: "slow" | "normal" | "fast" | undefined
  separator?: keyof typeof SEPARATOR | undefined
  reverse?: boolean | undefined
}) {
  // Etapas paradas, separadas por faixas de linhas finas (sem movimento).
  if (look === "hatch") {
    return (
      <ol className="site-hatch" aria-label={items.join(" · ")}>
        <li aria-hidden className="site-hatch-fill" />
        {items.map((text, i) => (
          <li key={i} className="contents">
            <span className="site-hatch-label">{text}</span>
            <span aria-hidden className="site-hatch-fill" />
          </li>
        ))}
      </ol>
    )
  }
  // Repete as palavras para a faixa nunca ficar com buraco em telas largas.
  const min = look === "pill" ? 10 : 8
  const filled = Array.from({ length: Math.max(1, Math.ceil(min / items.length)) }, () => items).flat()
  const sep = SEPARATOR[separator]
  const row = (key: string) => (
    <ul key={key} className="site-marquee-row">
      {filled.map((text, i) => (
        <li key={i} className="site-marquee-item">
          {text}
          {sep && look !== "pill" ? <span className="site-marquee-sep">{sep}</span> : null}
        </li>
      ))}
    </ul>
  )
  return (
    <div role="marquee" aria-label={items.join(" · ")} className="site-marquee" data-look={look} data-speed={speed} {...(reverse ? { "data-reverse": "" } : {})}>
      <div aria-hidden className="site-marquee-track">
        {row("a")}
        {row("b")}
      </div>
    </div>
  )
}

/** Fotos passando sozinhas (galeria "faixa em movimento"). A segunda cópia fica oculta para leitores de tela. */
export function SiteMarqueeMedia({ items }: { items: React.ReactNode[] }) {
  return (
    <div className="site-marquee site-marquee-media" data-speed="slow">
      <div className="site-marquee-track">
        <div className="site-marquee-row">{items}</div>
        <div className="site-marquee-row" aria-hidden>
          {items}
        </div>
      </div>
    </div>
  )
}
