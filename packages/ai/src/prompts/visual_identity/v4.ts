import { withGuidelines } from "../guidelines"
import type { PromptDefinition } from "../shared"
import { visualIdentityV2 } from "./v2"

/** Texto congelado da v4 (as listas não acompanham opções novas do catálogo). */
export const LAYOUT_GUIDE_V4 = `Layout (campo layout, obrigatório). O site é montado a partir de um catálogo fixo de seções; o layout define como cada uma aparece:
- hero: split | split-reverse | centered | banner. split = texto e imagem lado a lado; split-reverse = imagem primeiro; centered = texto centralizado com imagem larga abaixo; banner = faixa inteira na cor principal, sem imagem, para marcas fortes e diretas.
- about: image-left | image-right | text-only. text-only quando a história importa mais que a foto.
- features (serviços e diferenciais): cards | list | rows. cards = grade de cards; list = itens com ícone em duas colunas, mais leve; rows = linhas separadas por divisórias, mais editorial.
- cards: bordered | elevated | flat | filled. bordered = borda fina; elevated = sombra; flat = só o fundo; filled = preenchido na cor principal.
- header: light | dark | brand. light = fundo do site; dark = fundo escuro (cor do texto); brand = cor principal.
- headings: normal | uppercase. uppercase só para marcas com tom firme ou técnico, combinando com fonte condensada ou geométrica.
- rhythm: alternate | uniform | contrast. alternate = seções alternando fundo e superfície; uniform = mesmo fundo em tudo, mais minimalista; contrast = abertura e chamada final na cor principal.

Varie: não repita sempre split + cards + bordered + light + alternate. Escolha a combinação que expressa o conceito do negócio.

Quando houver diretrizes da agência sobre visual (estilo, tipografia, cores, densidade, cantos, sombras, cards, cabeçalho, hierarquia, minimalismo, contraste), traduza cada recomendação para a opção mais próxima disponível em colors, typography, radius, spacing, shadows e layout, e cite no rationale quais diretrizes guiaram as escolhas. Recursos que o catálogo não tem (animações complexas, efeitos, componentes novos) não entram.`

const base: PromptDefinition<"visual_identity"> = {
  ...visualIdentityV2,
  maxTokens: 10000,
  system: `${visualIdentityV2.system}\n\n${LAYOUT_GUIDE_V4}`,
  check: (out, state) => [
    ...(visualIdentityV2.check?.(out, state) ?? []),
    ...(out.layout ? [] : ["layout: campo obrigatório. Escolha hero, about, features, cards, header, headings e rhythm."]),
  ],
}

/** v4: escolhe também o layout das seções e traduz as diretrizes visuais da agência para tokens e layout. */
export const visualIdentityV4 = withGuidelines(base, 4)
