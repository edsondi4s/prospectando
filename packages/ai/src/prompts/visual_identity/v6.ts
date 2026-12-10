import { GENERATED_SECTION_KINDS, SECTION_LABELS, SECTION_VARIANTS, type SectionKind } from "@leadstudio/site-schema"
import { withGuidelines } from "../guidelines"
import { dataBlock, requireState, type PromptDefinition } from "../shared"
import { visualIdentityV2 } from "./v2"
import { visualIdentityV5 } from "./v5"

const catalog = GENERATED_SECTION_KINDS.map(
  (kind) => `- ${kind} (${SECTION_LABELS[kind]}): ${SECTION_VARIANTS[kind].map((v) => `${v.id} = ${v.description}`).join("; ")}`,
).join("\n")

const SECTIONS_GUIDE = `Modelo de cada seção (campo sections, obrigatório). Para cada tipo de seção usado na estrutura das páginas, escolha um modelo do catálogo:
${catalog}

Monte um site com personalidade e ritmo, no nível de um site premium feito por agência:
- Alterne seções com foto e seções tipográficas ou em faixa de cor; evite duas seções seguidas com o mesmo arranjo (texto e foto lado a lado em tudo deixa o site sem vida).
- Não escolha o primeiro modelo de cada lista por padrão; ele é só o mais simples.
- A abertura define o tom: immersive, video, background-center, overlap e panel causam mais impacto quando o ambiente, o produto ou a experiência vendem; minimal e banner para marcas tipográficas e diretas.
- Prefira numbered, steps, split ou band para serviços e diferenciais quando a lista contar uma história; masonry, mosaic ou featured para galerias de negócios visuais; background ou card para a chamada final.
- O conjunto precisa combinar com colors, typography, radius, shadows e layout (o layout continua valendo para cards, cabeçalho, títulos e ritmo de fundos).
- Quando as diretrizes da agência falarem de seções, abertura, galeria, movimento, hierarquia ou estilo, traduza para estes modelos. Movimento: o site já tem revelação suave ao rolar, elevação ao passar o mouse e vídeo de fundo; efeitos que o catálogo não tem não entram.`

const usedKinds = (state: Parameters<PromptDefinition<"visual_identity">["vars"]>[0]): SectionKind[] => [
  ...new Set(requireState(state, "page_structure").pages.flatMap((p) => p.sections)),
]

const base: PromptDefinition<"visual_identity"> = {
  ...visualIdentityV2,
  version: 6,
  maxTokens: 10000,
  system: `${visualIdentityV5.system.split("\n\nDiretrizes da agência:")[0]}\n\n${SECTIONS_GUIDE}`,
  vars: (state) => ({
    ...visualIdentityV2.vars(state),
    previous: dataBlock({
      segmento: requireState(state, "segment"),
      posicionamento: requireState(state, "positioning"),
      estrutura: requireState(state, "page_structure"),
    }),
  }),
  check: (out, state) => {
    const issues = [...(visualIdentityV5.check?.(out, state) ?? [])]
    const kinds = usedKinds(state)
    const missing = kinds.filter((k) => !out.sections?.[k])
    if (missing.length > 0) issues.push(`sections: escolha um modelo para cada seção usada; faltam ${missing.join(", ")}.`)
    const chosen = kinds.map((k) => out.sections?.[k]).filter(Boolean)
    const basic = kinds.filter((k) => out.sections?.[k] === SECTION_VARIANTS[k][0].id)
    if (chosen.length >= 4 && basic.length === chosen.length) {
      issues.push("sections: todas as seções estão no modelo mais simples. Varie os modelos para o site ter ritmo e personalidade.")
    }
    return issues
  },
}

/** v6: escolhe também o modelo de cada seção (mesmo catálogo dos modelos prontos premium). */
export const visualIdentityV6 = withGuidelines(base, 6)
