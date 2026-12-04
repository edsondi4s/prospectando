import { withGuidelines } from "../guidelines"
import type { PromptDefinition } from "../shared"
import { pageStructureV2 } from "./v2"

const HOME_RULE_V2 = '- A página "/" tem de 3 a 7 seções: o que o negócio faz, por que confiar e como entrar em contato, nessa ordem de importância.'
const HOME_RULE_V4 = `- A página "/" é a vitrine completa do site e tem de 5 a 8 seções: abertura, o que o negócio faz (services), por que confiar ou como funciona (about, benefits), prova visual quando o negócio é visual (gallery), dúvidas comuns (faq) e o fechamento com chamada (cta) e contato (contact).
- As demais páginas aprofundam um assunto e têm de 2 a 5 seções.`

const MIN_HOME = 5
const MAX_HOME = 8

const base: PromptDefinition<"page_structure"> = {
  ...pageStructureV2,
  version: 4,
  system: pageStructureV2.system.replace(HOME_RULE_V2, HOME_RULE_V4),
  check: (out, state) => {
    const issues = (pageStructureV2.check?.(out, state) ?? []).filter((i) => !i.startsWith('A página "/" tem '))
    const home = out.pages.find((p) => p.path === "/")
    if (home && (home.sections.length < MIN_HOME || home.sections.length > MAX_HOME)) {
      issues.push(`A página "/" tem ${home.sections.length} seções; use de ${MIN_HOME} a ${MAX_HOME} (vitrine completa do negócio).`)
    }
    if (home && !home.sections.includes("services")) issues.push('A página "/" precisa mostrar o que o negócio faz (seção "services").')
    return issues
  },
}

/** v4: home como vitrine completa (5 a 8 seções, com serviços), mais as diretrizes da agência. */
export const pageStructureV4 = withGuidelines(base, 4)
