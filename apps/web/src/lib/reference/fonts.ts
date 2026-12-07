import { FONT_CATALOG, FONT_IDS, type FontId } from "@leadstudio/site-schema"

/**
 * Fonte do site de referência → fonte do catálogo (auto-hospedada, licença
 * aberta). Quando a mesma fonte existe no catálogo, ela é usada; senão, a
 * mais parecida em desenho (fontes comerciais nunca são copiadas).
 */

const norm = (s: string) => s.toLowerCase().replace(/["']/g, "").replace(/[^a-z0-9]+/g, " ").trim()

const BY_LABEL = new Map(FONT_IDS.map((id) => [norm(FONT_CATALOG[id].label), id] as const))

/** Parecidas, em ordem de prioridade (o primeiro padrão que casar vence). */
const SIMILAR: readonly [RegExp, FontId][] = [
  [/bebas|anton|league gothic|barlow condensed|teko|big shoulders|oswald|fjalla|staatliches|antonio|condensed/, "oswald"],
  [/playfair|bodoni|didot|abril|prata|gloock|instrument serif|dm serif|young serif|ogg|editorial new|domaine/, "playfair-display"],
  [/cormorant|garamond|eb garamond|cardo|sorts mill|bellefair|italiana/, "cormorant-garamond"],
  [/fraunces|recoleta|cooper|gt sectra|canela|tiempos headline|roslindale|newsreader|reckless/, "fraunces"],
  [/baskerville|times|georgia|libre caslon|caslon|spectral|tinos/, "libre-baskerville"],
  [/merriweather|pt serif|noto serif|roboto slab|zilla|bitter|domine|arvo|slab/, "merriweather"],
  [/lora|crimson|alegreya|tiempos|freight|source serif|literata|charter/, "lora"],
  [/space grotesk|space mono|syne|unbounded|clash|cabinet|chillax|bricolage|darker grotesque/, "space-grotesk"],
  [/sora|lexend|red hat display|epilogue|be vietnam/, "sora"],
  [/manrope|satoshi|general sans|switzer|neue montreal|aeonik|graphik|suisse|inter tight|onest|geist/, "manrope"],
  [/plus jakarta|jakarta|gilroy|tt norms|tt commons|cera|sofia pro|mona sans|hubot/, "plus-jakarta-sans"],
  [/outfit|futura|avenir|circular|jost|urbanist|league spartan|spartan|kumbh|questrial|century gothic|josefin/, "outfit"],
  [/figtree|albert sans|readex|instrument sans|wix madefor|madefor/, "figtree"],
  [/archivo|roboto condensed|barlow|chivo|public sans|libre franklin|franklin|ibm plex sans|plex/, "archivo"],
  [/gotham|proxima|museo sans|metropolis|montserrat|hind|mulish|muli/, "montserrat"],
  [/quicksand|varela|nunito|comfortaa|baloo|fredoka|rubik|m plus rounded|rounded/, "nunito"],
  [/poppins|sf pro rounded|kanit|prompt/, "poppins"],
  [/raleway|josefin sans|catamaran|dosis/, "raleway"],
  [/lato|karla|cabin|carlito/, "lato"],
  [/open sans|noto sans|segoe|droid|pt sans|fira sans|ubuntu|oxygen/, "open-sans"],
  [/source sans|myriad|frutiger|calibri|trebuchet|verdana|tahoma/, "source-sans-3"],
  [/helvetica|arial|neue haas|haas|roboto|sf pro|system ui|apple system|blinkmacsystemfont|inter/, "inter"],
]

const GENERIC = new Set(["sans serif", "serif", "monospace", "cursive", "fantasy", "system ui", "ui sans serif", "ui serif", "inherit", "initial", "unset", "var"])

/** Primeiro nome de família útil numa lista do CSS (ignora genéricos, placeholders e variáveis). */
export function primaryFamily(stack: string): string | null {
  for (const raw of stack.split(",")) {
    const name = norm(raw.replace(/var\([^)]*\)/g, "")).replace(/\b(placeholder|fallback|variable|vf)\b/g, "").trim()
    if (!name || GENERIC.has(name) || name.startsWith("apple system") || name.length > 60) continue
    return name
  }
  return null
}

/** Genérico declarado na lista (para quando o nome não é conhecido). */
function genericOf(stack: string): "serif" | "mono" | "sans" {
  const s = stack.toLowerCase()
  if (/(^|,)\s*serif\b|ui-serif/.test(s)) return "serif"
  if (/monospace/.test(s)) return "mono"
  return "sans"
}

export interface FontMatch {
  id: FontId
  /** Nome original da referência (para explicar a troca). */
  original: string
  exact: boolean
}

export function matchFont(name: string, stack = ""): FontMatch {
  const key = norm(name)
  const exact = BY_LABEL.get(key)
  if (exact) return { id: exact, original: name, exact: true }
  for (const [re, id] of SIMILAR) if (re.test(key)) return { id, original: name, exact: false }
  const generic = genericOf(stack)
  return { id: generic === "serif" ? "source-serif-4" : generic === "mono" ? "space-grotesk" : "inter", original: name, exact: false }
}

/** "inter" → "Inter" (para mostrar ao usuário o nome original de forma legível). */
export function displayName(normalized: string): string {
  return normalized.replace(/\b\w/g, (c) => c.toUpperCase())
}
