import { withGuidelines } from "../guidelines"
import type { PromptDefinition } from "../shared"
import { visualIdentityV2 } from "./v2"

const LAYOUT_GUIDE_V5 = `Layout (campo layout, obrigatório). O site é montado a partir de um catálogo fixo de seções; o layout define como cada uma aparece:
- hero: split | split-reverse | centered | banner | immersive. split = texto e imagem lado a lado; split-reverse = imagem primeiro; centered = texto centralizado com imagem larga abaixo; banner = faixa inteira na cor principal, sem imagem; immersive = foto ou vídeo em tela cheia com camada escura e o texto em branco por cima, o mais impactante para negócios em que o ambiente, o produto ou a experiência vendem (gastronomia, beleza, hospedagem, academias, eventos).
- about: image-left | image-right | text-only. text-only quando a história importa mais que a foto.
- features (serviços e diferenciais): cards | list | rows. cards = grade de cards; list = itens com ícone em duas colunas, mais leve; rows = linhas separadas por divisórias, mais editorial.
- cards: bordered | elevated | flat | filled. bordered = borda fina; elevated = sombra; flat = só o fundo; filled = preenchido na cor principal.
- header: light | dark | brand. light = fundo do site; dark = fundo escuro (cor do texto); brand = cor principal.
- headings: normal | uppercase. uppercase só para marcas com tom firme ou técnico, combinando com fonte condensada ou geométrica.
- rhythm: alternate | uniform | contrast. alternate = seções alternando fundo e superfície; uniform = mesmo fundo em tudo, mais minimalista; contrast = abertura e chamada final na cor principal.

Varie: não repita sempre split + cards + bordered + light + alternate. Escolha a combinação que expressa o conceito do negócio.

Acabamento premium (já incluso no catálogo, você não precisa pedir): fotos reais de banco licenciado no lugar dos placeholders, vídeo de fundo no hero immersive, chamada final com foto de fundo, revelação suave dos blocos ao rolar a página, elevação de cards e botões ao passar o mouse e cabeçalho fixo com desfoque. Use shadows "soft" ou "strong" quando cards elevated combinarem com o conceito; com immersive, prefira header dark ou brand.`

const IMAGERY_GUIDE = `Imagens (campo imagery, obrigatório). As fotos e o vídeo vêm de um banco de imagens licenciado, buscado em inglês:
- keywords: 2 a 6 termos curtos em inglês (1 a 3 palavras cada) que descrevem o que deve aparecer nas fotos deste negócio: produtos, ambiente, ofício, materiais. Concretos e visuais ("sourdough bread", "bakery counter", "coffee cup"), nunca abstratos ("quality", "success") nem nomes próprios.
- videoQuery: uma busca curta em inglês para um vídeo de fundo de 5 a 30 segundos, com movimento calmo e ligado ao ofício (ex.: "baker kneading dough", "barber cutting hair"). Pessoas sem rosto em destaque funcionam melhor.`

const GUIDELINES_NOTE = `Quando houver diretrizes da agência sobre visual (estilo, tipografia, cores, densidade, cantos, sombras, cards, cabeçalho, hierarquia, minimalismo, contraste, imagens, movimento), traduza cada recomendação para a opção mais próxima disponível em colors, typography, radius, spacing, shadows, layout e imagery, e cite no rationale quais diretrizes guiaram as escolhas. Componentes que o catálogo não tem não entram.`

const base: PromptDefinition<"visual_identity"> = {
  ...visualIdentityV2,
  version: 5,
  maxTokens: 10000,
  system: `${visualIdentityV2.system}\n\n${LAYOUT_GUIDE_V5}\n\n${IMAGERY_GUIDE}\n\n${GUIDELINES_NOTE}`,
  check: (out, state) => [
    ...(visualIdentityV2.check?.(out, state) ?? []),
    ...(out.layout ? [] : ["layout: campo obrigatório. Escolha hero, about, features, cards, header, headings e rhythm."]),
    ...(out.imagery ? [] : ["imagery: campo obrigatório. Informe keywords (2 a 6 termos em inglês) e videoQuery (em inglês)."]),
  ],
}

/** v5: hero imersivo, fotos e vídeo de banco licenciado (imagery) e acabamento com movimento. */
export const visualIdentityV5 = withGuidelines(base, 5)
