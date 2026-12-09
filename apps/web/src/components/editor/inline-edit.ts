/**
 * Edição direta na prévia: liga um elemento clicado ao campo do conteúdo da
 * seção que gerou aquele texto (pela igualdade do texto) e grava o novo valor
 * no mesmo caminho. Campos que não são texto visível (ícone, destino do botão)
 * ficam de fora.
 */

export type ContentPath = (string | number)[]

export interface TextLeaf {
  path: ContentPath
  value: string
}

const SKIP_KEYS = new Set(["icon", "target", "href", "url", "imageDescription"])

const squash = (s: string) => s.replace(/\s+/g, " ").trim()

/** Todos os textos do conteúdo com o caminho de cada um. */
export function textLeaves(content: unknown, path: ContentPath = []): TextLeaf[] {
  if (typeof content === "string") return content.trim() ? [{ path, value: content }] : []
  if (Array.isArray(content)) return content.flatMap((v, i) => textLeaves(v, [...path, i]))
  if (content && typeof content === "object") {
    return Object.entries(content).flatMap(([k, v]) => (SKIP_KEYS.has(k) ? [] : textLeaves(v, [...path, k])))
  }
  return []
}

/** Procura, do elemento clicado até a seção, o primeiro cujo texto é um campo do conteúdo. */
export function matchEditable(target: Element, boundary: Element, content: unknown): { el: HTMLElement; leaf: TextLeaf } | null {
  const leaves = textLeaves(content)
  if (leaves.length === 0) return null
  const byText = new Map<string, TextLeaf>()
  for (const l of leaves) {
    const key = squash(l.value)
    if (!byText.has(key)) byText.set(key, l)
  }
  for (let el: Element | null = target; el && el !== boundary; el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue
    const leaf = byText.get(squash(el.textContent))
    if (leaf) return { el, leaf }
  }
  return null
}

/** Cópia do conteúdo com o valor trocado no caminho (sem alterar o original). */
export function setAt<T>(content: T, path: ContentPath, value: string): T {
  if (path.length === 0) return value as T
  const [head, ...rest] = path
  if (Array.isArray(content)) {
    const copy = [...content] as unknown[]
    copy[head as number] = setAt(copy[head as number], rest, value)
    return copy as T
  }
  const obj = content as Record<string, unknown>
  return { ...obj, [head as string]: setAt(obj[head as string], rest, value) } as T
}

/** Texto de uma imagem da prévia (alt da foto ou descrição do espaço reservado). */
export function imageKey(el: Element): string | null {
  if (el instanceof HTMLImageElement) return el.alt.trim() || null
  const label = el.getAttribute("aria-label")
  return label ? label.replace(/^Imagem ilustrativa:\s*/, "").trim() || null : null
}
