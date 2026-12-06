export interface ScriptTag {
  src?: string
  code?: string
}

/** Separa o snippet oficial (HTML gerado por nós a partir do ID validado) em tags com nonce. */
export function snippetTags(html: string): { scripts: ScriptTag[]; noscript: string[] } {
  const scripts: ScriptTag[] = []
  for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\ssrc="([^"]+)"/.exec(m[1] ?? "")?.[1]
    scripts.push(src ? { src } : { code: m[2] ?? "" })
  }
  const noscript = [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map((m) => m[1] ?? "")
  return { scripts, noscript }
}
