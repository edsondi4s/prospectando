import { trackingSnippet, type IntegrationProviderId, type ScriptPlacement } from "@leadstudio/site-schema"
import { snippetTags, type ScriptTag } from "@/lib/snippet-tags"

/**
 * Pixels e scripts aprovados do site publicado. Só existem no domínio do site
 * (nunca no painel) e rodam com o nonce da CSP do site.
 */
export function SiteIntegrations({
  nonce,
  integrations,
  scripts,
  placement,
}: {
  nonce: string | undefined
  integrations: { provider: IntegrationProviderId; id: string }[]
  scripts: { placement: ScriptPlacement; content: string }[]
  placement: ScriptPlacement
}) {
  const tags: ScriptTag[] = []
  const noscript: string[] = []
  if (placement === "head") {
    for (const integration of integrations) {
      const snippet = trackingSnippet(integration.provider, integration.id)
      const head = snippetTags(snippet.head)
      tags.push(...head.scripts)
      if (snippet.bodyStart) noscript.push(...snippetTags(snippet.bodyStart).noscript)
    }
  }
  for (const script of scripts) if (script.placement === placement) tags.push({ code: script.content })
  return (
    <>
      {tags.map((tag, i) =>
        tag.src ? (
          <script key={`s${i}`} nonce={nonce} src={tag.src} async />
        ) : (
          <script key={`s${i}`} nonce={nonce} dangerouslySetInnerHTML={{ __html: tag.code ?? "" }} />
        ),
      )}
      {noscript.map((html, i) => (
        <noscript key={`n${i}`} dangerouslySetInnerHTML={{ __html: html }} />
      ))}
    </>
  )
}
