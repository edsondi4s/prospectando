/**
 * robots.txt (RFC 9309): o grupo cujo user-agent casa com o nosso produto
 * ("leadstudiobot") ou, sem ele, o grupo "*". Entre as regras que casam com o
 * caminho, vale a mais longa; em empate, Allow vence. Suporta `*` e `$`.
 */
export const ROBOTS_PRODUCT = "leadstudiobot"

interface Rule {
  allow: boolean
  pattern: string
}

function groupsOf(text: string): { agents: string[]; rules: Rule[] }[] {
  const groups: { agents: string[]; rules: Rule[] }[] = []
  let current: { agents: string[]; rules: Rule[] } | null = null
  let lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim()
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!m) continue
    const key = (m[1] ?? "").toLowerCase()
    const value = (m[2] ?? "").trim()
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false
      if (!current || value === "") continue
      current.rules.push({ allow: key === "allow", pattern: value })
    } else {
      lastWasAgent = false
    }
  }
  return groups
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$")
  const body = anchored ? pattern.slice(0, -1) : pattern
  const re = body
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*")
  return new RegExp(`^${re}${anchored ? "$" : ""}`).test(path)
}

/** O caminho (com query) pode ser lido pelo nosso robô? */
export function robotsAllows(text: string, pathWithQuery: string): boolean {
  const groups = groupsOf(text)
  const ours = groups.filter((g) => g.agents.some((a) => a !== "*" && ROBOTS_PRODUCT.includes(a)))
  const chosen = ours.length > 0 ? ours : groups.filter((g) => g.agents.includes("*"))
  const rules = chosen.flatMap((g) => g.rules)
  let best: Rule | null = null
  for (const rule of rules) {
    if (!matches(rule.pattern, pathWithQuery)) continue
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule
  }
  return best ? best.allow : true
}
