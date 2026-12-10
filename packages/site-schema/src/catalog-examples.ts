import { starterPresetFor } from "./starter"

/** Exemplos para os campos do cadastro de item, de acordo com o segmento do negócio. */
export interface CatalogExample {
  name: string
  category: string
  price: string
  summary: string
}

const EXAMPLES: Record<string, CatalogExample> = {
  padaria: { name: "Ex.: Bolo de cenoura com chocolate", category: "Ex.: Bolos", price: "Ex.: R$ 45,00", summary: "Ex.: Bolo caseiro feito no dia, com cobertura de chocolate meio amargo." },
  restaurante: { name: "Ex.: Moqueca de peixe para dois", category: "Ex.: Pratos principais", price: "Ex.: R$ 89,90", summary: "Ex.: Peixe fresco no leite de coco, com arroz e pirão." },
  beleza: { name: "Ex.: Corte e escova", category: "Ex.: Cabelo", price: "Ex.: A partir de R$ 70", summary: "Ex.: Corte personalizado e finalização com escova modelada." },
  saude: { name: "Ex.: Limpeza e avaliação", category: "Ex.: Prevenção", price: "Ex.: R$ 150,00", summary: "Ex.: Consulta de rotina com limpeza completa e orientação." },
  pet: { name: "Ex.: Banho e tosa (porte médio)", category: "Ex.: Banho e tosa", price: "Ex.: R$ 80,00", summary: "Ex.: Banho com produtos adequados à pelagem e tosa higiênica." },
  fitness: { name: "Ex.: Plano mensal de musculação", category: "Ex.: Planos", price: "Ex.: R$ 99,90 por mês", summary: "Ex.: Acesso livre à musculação com acompanhamento de instrutor." },
  automotivo: { name: "Ex.: Troca de óleo e filtro", category: "Ex.: Revisão", price: "Ex.: A partir de R$ 160", summary: "Ex.: Óleo e filtro trocados com checagem de 20 itens." },
  profissional: { name: "Ex.: Consultoria inicial", category: "Ex.: Consultoria", price: "Ex.: R$ 250,00", summary: "Ex.: Reunião de uma hora para entender o caso e indicar o caminho." },
  casa: { name: "Ex.: Instalação de ar-condicionado", category: "Ex.: Instalações", price: "Ex.: A partir de R$ 350", summary: "Ex.: Instalação completa de split até 12.000 BTUs, com garantia." },
  educacao: { name: "Ex.: Aulas de inglês em grupo", category: "Ex.: Idiomas", price: "Ex.: R$ 290,00 por mês", summary: "Ex.: Duas aulas por semana em turmas pequenas, do básico ao avançado." },
  hospedagem: { name: "Ex.: Suíte casal com vista", category: "Ex.: Quartos", price: "Ex.: A partir de R$ 320 a diária", summary: "Ex.: Cama queen, varanda e café da manhã incluso." },
  loja: { name: "Ex.: Vestido midi floral", category: "Ex.: Vestidos", price: "Ex.: R$ 159,90", summary: "Ex.: Tecido leve, do P ao GG, em três estampas." },
}

const GENERIC: CatalogExample = {
  name: "Ex.: Nome do produto ou serviço",
  category: "Ex.: Categoria",
  price: "Ex.: R$ 100,00",
  summary: "Ex.: Uma ou duas frases dizendo o que está incluso.",
}

export function catalogExampleFor(business: { name?: string | null; category?: string | null; niche?: string | null }): CatalogExample {
  const preset = starterPresetFor({ name: business.name ?? "", category: business.category ?? null, niche: business.niche ?? null })
  return EXAMPLES[preset.id] ?? GENERIC
}
