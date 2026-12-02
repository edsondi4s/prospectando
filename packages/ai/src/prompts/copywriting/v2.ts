import { copywritingOutput } from "../../steps"
import { copyIssues, WRITING_PRINCIPLES } from "../design"
import { BASE_RULES, brief, dataBlock, leadData, requireState, type PromptDefinition } from "../shared"

/** v2: escrita orientada ao visitante, botões que dizem o que acontece, sem enfeites de template. */
export const copywritingV2: PromptDefinition<"copywriting"> = {
  step: "copywriting",
  version: 2,
  effort: "medium",
  maxTokens: 32000,
  schema: copywritingOutput,
  system: `${BASE_RULES}

Etapa: textos do site. Escreva o conteúdo de cada seção definida na estrutura, no idioma do plano.
- Uma entrada em pages por página da estrutura, na mesma ordem, com as seções exatamente na ordem e nos tipos definidos.
- seo.title: 10 a 60 caracteres, único por página, com o nome do negócio. seo.description: 50 a 160 caracteres.
- Textos curtos, concretos e escaneáveis; nada de jargão de marketing vazio. Respeite o tom e as palavras a evitar do posicionamento.

${WRITING_PRINCIPLES}

- Descrições de imagem (imageDescription, gallery): descrevem uma foto ilustrativa que o dono poderá substituir; não afirme que é do próprio negócio.
- CTAs: "whatsapp" ou "phone" só se houver telefone em <lead_data>; "services" só se existir seção ou página de serviços.
- FAQ: perguntas que clientes desse tipo de negócio costumam fazer; responda sem inventar preços, prazos ou políticas — oriente a entrar em contato quando a resposta depender do negócio.`,
  template: `<lead_data>
{{lead}}
</lead_data>

<brief>
{{brief}}
</brief>

<previous_steps>
{{previous}}
</previous_steps>

Escreva os textos de todas as páginas.`,
  vars: (state) => ({
    lead: leadData(state),
    brief: brief(state),
    previous: dataBlock({
      analise: requireState(state, "analyze_lead"),
      segmento: requireState(state, "segment"),
      posicionamento: requireState(state, "positioning"),
      plano: requireState(state, "site_plan"),
      estrutura: requireState(state, "page_structure"),
    }),
  }),
  check: (out, state) => {
    const issues: string[] = []
    const structure = requireState(state, "page_structure").pages
    if (out.pages.length !== structure.length) issues.push(`Esperadas ${structure.length} páginas; recebidas ${out.pages.length}.`)
    const titles = new Set<string>()
    out.pages.forEach((page, i) => {
      const expected = structure.find((p) => p.path === page.path)
      if (!expected) {
        issues.push(`A página ${page.path} não está na estrutura.`)
        return
      }
      const kinds = page.sections.map((s) => s.kind)
      if (kinds.join(",") !== expected.sections.join(",")) {
        issues.push(`Em ${page.path} as seções devem ser exatamente: ${expected.sections.join(", ")} (recebido: ${kinds.join(", ")}).`)
      }
      const { title, description } = page.seo
      if (title.length < 10 || title.length > 60) issues.push(`pages[${i}].seo.title tem ${title.length} caracteres; use 10 a 60.`)
      if (description.length < 50 || description.length > 160) {
        issues.push(`pages[${i}].seo.description tem ${description.length} caracteres; use 50 a 160.`)
      }
      if (titles.has(title.toLowerCase())) issues.push(`pages[${i}].seo.title repete o título de outra página.`)
      titles.add(title.toLowerCase())
    })
    issues.push(...copyIssues(out))
    return issues
  },
}
