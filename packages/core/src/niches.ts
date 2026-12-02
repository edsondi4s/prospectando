/**
 * Catálogo de nichos (português → tags do OpenStreetMap). Módulo puro, sem
 * dependências: usado no servidor (consulta Overpass) e no navegador (sugestões).
 */

export interface TagFilter {
  key: string
  values: string[]
  /** Filtro adicional em `cuisine` (ex.: pizzaria = restaurante + pizza). */
  cuisine?: string[]
}

export interface NicheEntry {
  label: string
  aliases: string[]
  filters: TagFilter[]
}

const FOOD = ["restaurant", "fast_food", "cafe"]

/** Termos em português → tags do OpenStreetMap. Aliases são comparados sem acentos. */
export const NICHE_CATALOG: readonly NicheEntry[] = [
  { label: "Padaria", aliases: ["padaria", "panificadora"], filters: [{ key: "shop", values: ["bakery"] }] },
  { label: "Confeitaria", aliases: ["confeitaria", "doceria", "doces", "bolos"], filters: [{ key: "shop", values: ["confectionery", "pastry"] }] },
  { label: "Restaurante", aliases: ["restaurante", "restaurantes"], filters: [{ key: "amenity", values: ["restaurant"] }] },
  { label: "Pizzaria", aliases: ["pizzaria", "pizza"], filters: [{ key: "amenity", values: FOOD, cuisine: ["pizza"] }] },
  { label: "Hamburgueria", aliases: ["hamburgueria", "hamburguer", "burger"], filters: [{ key: "amenity", values: FOOD, cuisine: ["burger"] }] },
  { label: "Restaurante japonês", aliases: ["japones", "sushi", "temakeria"], filters: [{ key: "amenity", values: FOOD, cuisine: ["sushi", "japanese"] }] },
  { label: "Lanchonete", aliases: ["lanchonete", "lanches", "fast food"], filters: [{ key: "amenity", values: ["fast_food"] }] },
  { label: "Cafeteria", aliases: ["cafeteria", "cafe"], filters: [{ key: "amenity", values: ["cafe"] }] },
  { label: "Bar", aliases: ["bar", "bares", "boteco", "pub"], filters: [{ key: "amenity", values: ["bar", "pub"] }] },
  { label: "Sorveteria", aliases: ["sorveteria", "sorvete", "acaiteria", "acai"], filters: [{ key: "amenity", values: ["ice_cream"] }] },
  { label: "Açougue", aliases: ["acougue", "casa de carnes"], filters: [{ key: "shop", values: ["butcher"] }] },
  { label: "Mercado", aliases: ["mercado", "supermercado", "mercearia", "minimercado"], filters: [{ key: "shop", values: ["supermarket", "convenience", "greengrocer"] }] },
  { label: "Hortifrúti", aliases: ["hortifruti", "sacolao", "quitanda"], filters: [{ key: "shop", values: ["greengrocer"] }] },
  { label: "Academia", aliases: ["academia", "crossfit", "pilates", "musculacao"], filters: [{ key: "leisure", values: ["fitness_centre", "sports_centre"] }] },
  { label: "Salão de beleza", aliases: ["salao de beleza", "salao", "cabeleireiro", "cabeleireira", "cabelo"], filters: [{ key: "shop", values: ["hairdresser", "beauty"] }] },
  { label: "Barbearia", aliases: ["barbearia", "barbeiro"], filters: [{ key: "shop", values: ["hairdresser"] }] },
  { label: "Estética", aliases: ["estetica", "manicure", "unhas", "depilacao", "sobrancelha"], filters: [{ key: "shop", values: ["beauty", "cosmetics"] }] },
  { label: "Clínica odontológica", aliases: ["dentista", "odontologia", "odontologica", "odontologico"], filters: [{ key: "amenity", values: ["dentist"] }, { key: "healthcare", values: ["dentist"] }] },
  { label: "Clínica médica", aliases: ["clinica", "medico", "consultorio"], filters: [{ key: "amenity", values: ["clinic", "doctors"] }, { key: "healthcare", values: ["clinic", "doctor"] }] },
  { label: "Fisioterapia", aliases: ["fisioterapia", "fisioterapeuta"], filters: [{ key: "healthcare", values: ["physiotherapist"] }] },
  { label: "Psicologia", aliases: ["psicologo", "psicologa", "psicologia", "terapia"], filters: [{ key: "healthcare", values: ["psychotherapist"] }] },
  { label: "Farmácia", aliases: ["farmacia", "drogaria"], filters: [{ key: "amenity", values: ["pharmacy"] }] },
  { label: "Ótica", aliases: ["otica", "oculos"], filters: [{ key: "shop", values: ["optician"] }] },
  { label: "Pet shop", aliases: ["pet shop", "petshop", "pet", "banho e tosa"], filters: [{ key: "shop", values: ["pet", "pet_grooming"] }] },
  { label: "Veterinário", aliases: ["veterinario", "veterinaria", "clinica veterinaria"], filters: [{ key: "amenity", values: ["veterinary"] }] },
  { label: "Oficina mecânica", aliases: ["oficina", "mecanica", "mecanico", "auto center"], filters: [{ key: "shop", values: ["car_repair", "tyres"] }] },
  { label: "Autopeças", aliases: ["autopecas", "auto pecas"], filters: [{ key: "shop", values: ["car_parts"] }] },
  { label: "Lava-rápido", aliases: ["lava rapido", "lava jato", "lavajato", "estetica automotiva"], filters: [{ key: "amenity", values: ["car_wash"] }] },
  { label: "Autoescola", aliases: ["autoescola", "auto escola", "cfc"], filters: [{ key: "amenity", values: ["driving_school"] }] },
  { label: "Hotel", aliases: ["hotel", "hoteis"], filters: [{ key: "tourism", values: ["hotel", "motel"] }] },
  { label: "Pousada", aliases: ["pousada", "hostel", "hospedagem"], filters: [{ key: "tourism", values: ["guest_house", "hostel"] }] },
  { label: "Imobiliária", aliases: ["imobiliaria", "corretor", "imoveis"], filters: [{ key: "office", values: ["estate_agent"] }, { key: "shop", values: ["estate_agent"] }] },
  { label: "Advocacia", aliases: ["advogado", "advogada", "advocacia", "escritorio de advocacia"], filters: [{ key: "office", values: ["lawyer"] }] },
  { label: "Contabilidade", aliases: ["contabilidade", "contador", "contabil"], filters: [{ key: "office", values: ["accountant", "tax_advisor"] }] },
  { label: "Arquitetura", aliases: ["arquiteto", "arquitetura"], filters: [{ key: "office", values: ["architect"] }] },
  { label: "Escola", aliases: ["escola", "colegio"], filters: [{ key: "amenity", values: ["school", "kindergarten"] }] },
  { label: "Curso de idiomas", aliases: ["idiomas", "curso de ingles", "ingles", "escola de idiomas"], filters: [{ key: "amenity", values: ["language_school"] }] },
  { label: "Floricultura", aliases: ["floricultura", "flores"], filters: [{ key: "shop", values: ["florist"] }] },
  { label: "Papelaria", aliases: ["papelaria"], filters: [{ key: "shop", values: ["stationery"] }] },
  { label: "Gráfica", aliases: ["grafica", "copiadora", "impressao"], filters: [{ key: "shop", values: ["copyshop"] }, { key: "craft", values: ["printer"] }] },
  { label: "Loja de roupas", aliases: ["roupas", "loja de roupas", "moda", "boutique"], filters: [{ key: "shop", values: ["clothes", "boutique"] }] },
  { label: "Calçados", aliases: ["calcados", "sapataria", "sapatos"], filters: [{ key: "shop", values: ["shoes"] }] },
  { label: "Joalheria", aliases: ["joalheria", "joias", "relojoaria"], filters: [{ key: "shop", values: ["jewelry", "watches"] }] },
  { label: "Móveis", aliases: ["moveis", "loja de moveis", "decoracao"], filters: [{ key: "shop", values: ["furniture", "interior_decoration"] }] },
  { label: "Material de construção", aliases: ["material de construcao", "construcao", "ferragens", "ferragem"], filters: [{ key: "shop", values: ["hardware", "doityourself", "trade"] }] },
  { label: "Marcenaria", aliases: ["marcenaria", "marceneiro"], filters: [{ key: "craft", values: ["carpenter", "joiner"] }] },
  { label: "Eletricista", aliases: ["eletricista"], filters: [{ key: "craft", values: ["electrician"] }] },
  { label: "Encanador", aliases: ["encanador", "hidraulica"], filters: [{ key: "craft", values: ["plumber"] }] },
  { label: "Lavanderia", aliases: ["lavanderia"], filters: [{ key: "shop", values: ["laundry", "dry_cleaning"] }] },
  { label: "Estúdio de tatuagem", aliases: ["tatuagem", "tattoo", "piercing"], filters: [{ key: "shop", values: ["tattoo"] }] },
  { label: "Loja de celulares", aliases: ["celular", "celulares", "assistencia tecnica"], filters: [{ key: "shop", values: ["mobile_phone", "electronics", "computer"] }] },
]

export function normalizeTerm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/**
 * Nichos do catálogo citados no termo digitado (comparação por palavras inteiras,
 * sem acentos). Se o termo for exatamente o nome ou um sinônimo de um nicho
 * (ex.: escolhido nas sugestões), só esse nicho é usado.
 */
export function matchNiches(keyword: string): NicheEntry[] {
  const normalized = normalizeTerm(keyword)
  const exact = NICHE_CATALOG.find((entry) => normalizeTerm(entry.label) === normalized || entry.aliases.includes(normalized))
  if (exact) return [exact]
  const term = ` ${normalized} `
  return NICHE_CATALOG.filter((entry) => entry.aliases.some((alias) => term.includes(` ${alias} `)))
}


/** Sugestões exibidas como atalhos na tela de prospecção. */
export const POPULAR_NICHES = [
  "Padaria",
  "Restaurante",
  "Salão de beleza",
  "Clínica odontológica",
  "Pet shop",
  "Oficina mecânica",
  "Academia",
  "Advocacia",
  "Contabilidade",
  "Imobiliária",
] as const

/** Rótulo e sinônimos de cada nicho, para autocomplete. */
export function nicheSuggestions(): { label: string; aliases: string[] }[] {
  return NICHE_CATALOG.map((n) => ({ label: n.label, aliases: n.aliases }))
}
