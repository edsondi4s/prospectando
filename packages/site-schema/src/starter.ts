import { z } from "zod"
import { enforcePaletteContrast } from "./color"
import { SCHEMA_VERSION, type SiteDocument } from "./document"
import type { MediaLibrary } from "./media"
import type { IconName, SiteNode } from "./node"
import {
  composeFooter,
  composeHeader,
  composePage,
  composeSection,
  defaultFooterTone,
  defaultIdFactory,
  type ComposeContext,
  type CtaTarget,
  type SectionContent,
  type SectionKind,
} from "./sections"
import { templateFromReference, type VisualReference } from "./reference"
import { starterTemplate, type StarterTemplateId, type ThemeSeed } from "./starter-templates"
import type { Layout, Palette } from "./tokens"

/**
 * Site por modelo pronto (sem IA). Monta um SiteDocument a partir dos dados
 * REAIS do lead e de um modelo por segmento: paleta, fontes, textos-base e
 * serviços típicos do ramo. Nada de números, depoimentos ou prêmios; contato e
 * avaliação só aparecem se vierem do cadastro do lead.
 *
 * Os serviços listados são os típicos do segmento e devem ser revisados antes
 * de mostrar ao cliente. A variante (paleta e título) é escolhida pelo nome do
 * lead, para que dois negócios do mesmo ramo não fiquem idênticos.
 */

export interface StarterLead {
  name: string
  category?: string | null
  niche?: string | null
  phone_display?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  state?: string | null
  rating?: number | null
  ratings_count?: number | null
  /** Textos do próprio negócio (formulário "Crie seu site"); substituem os do segmento. */
  slogan?: string | null
  about?: string | null
  services?: readonly string[] | null
}

interface Item {
  title: string
  description: string
  icon: IconName
}

interface Preset {
  id: string
  match: RegExp
  /** Nome do ramo para títulos e SEO quando o lead não tem categoria. */
  label: string
  themes: [ThemeSeed, ThemeSeed]
  /** Títulos do hero; `{cidade}` vira " em <cidade>" (ou some). */
  headlines: [string, string]
  sub: string
  heroImage: string
  aboutHeading: string
  /** `{nome}` e `{cidade}` são substituídos. */
  about: string
  aboutImage: string
  servicesHeading: string
  servicesIntro: string
  items: Item[]
  cta: { headline: string; text: string; label: string; target: CtaTarget }
  contactHeading: string
  contactText: string
  headerCta: string
  tagline: string
}

const light = (primary: string, secondary: string, accent: string, background = "#ffffff", surface = "#f6f6f4", text = "#1c1c1c", mutedText = "#55534e") =>
  ({ background, surface, text, mutedText, primary, secondary, accent })

export const STARTER_PRESETS: Preset[] = [
  {
    id: "padaria",
    match: /padaria|panificadora|confeit|doceria|doce|bolo|cafeteria|\bcafe\b|sorvet|acai/,
    label: "Padaria",
    themes: [
      { colors: light("#7a3e12", "#f1e4d3", "#b4651f", "#fffdf9", "#f6eee3", "#2b1d12", "#6a5847"), heading: "lora", body: "nunito", radius: "md", shadows: "soft" },
      { colors: light("#8c2f39", "#f4e7e1", "#c97b3d", "#ffffff", "#f8f1ec", "#2a1b1b", "#64514e"), heading: "playfair-display", body: "lato", radius: "lg", shadows: "soft" },
    ],
    headlines: ["Fornadas do dia, feitas aqui perto{cidade}", "Pão fresco, doces e café para a sua rotina{cidade}"],
    sub: "Passe para buscar ou faça sua encomenda com antecedência para festas e eventos.",
    heroImage: "Balcão com pães e doces recém-saídos do forno",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende{cidade} com produção própria e atendimento de bairro. Fale com a equipe para conhecer as opções do dia e combinar encomendas.",
    aboutImage: "Equipe preparando massas na cozinha",
    servicesHeading: "O que você encontra",
    servicesIntro: "Uma seleção do que costuma sair do nosso forno.",
    items: [
      { title: "Pães do dia", description: "Pães variados para o café da manhã e o lanche da tarde.", icon: "utensils" },
      { title: "Bolos e doces", description: "Bolos, tortas e doces para o dia a dia ou para comemorar.", icon: "heart" },
      { title: "Salgados", description: "Salgados assados e fritos, também por encomenda.", icon: "star" },
      { title: "Encomendas", description: "Pedidos para festas, reuniões e eventos, combinados com antecedência.", icon: "calendar" },
    ],
    cta: { headline: "Vai receber gente em casa?", text: "Conte quantas pessoas e a data, e a gente monta o pedido com você.", label: "Fazer encomenda", target: "whatsapp" },
    contactHeading: "Onde estamos",
    contactText: "Passe na loja ou chame para tirar dúvidas e fazer pedidos.",
    headerCta: "Fazer encomenda",
    tagline: "Fornadas do dia e encomendas sob medida.",
  },
  {
    id: "restaurante",
    match: /restaurante|pizza|hamburg|burger|lanch|japones|sushi|temaker|\bbar\b|boteco|bistro|churrasc|acougue|casa de carnes/,
    label: "Restaurante",
    themes: [
      { colors: light("#9b2915", "#f3e9df", "#d98e04", "#fffcf7", "#f7efe6", "#231a14", "#5f5248"), heading: "playfair-display", body: "lato", radius: "sm", shadows: "soft" },
      { colors: light("#1f5f4a", "#e6efe9", "#c2683a", "#ffffff", "#f1f5f1", "#16211c", "#4c5a53"), heading: "oswald", body: "work-sans", radius: "md", shadows: "none" },
    ],
    headlines: ["Comida bem feita para comer aqui ou levar{cidade}", "Sua próxima refeição começa aqui{cidade}"],
    sub: "Veja o que servimos, chame para pedir e combine retirada ou entrega.",
    heroImage: "Prato servido em mesa com luz natural",
    aboutHeading: "Sobre a casa",
    about: "A {nome} recebe clientes{cidade} com cozinha própria e atendimento atencioso. Chame a equipe para saber o cardápio do dia e os horários.",
    aboutImage: "Salão do restaurante com mesas postas",
    servicesHeading: "Como atendemos",
    servicesIntro: "Escolha o jeito que fica melhor para você.",
    items: [
      { title: "No salão", description: "Mesa para almoçar ou jantar com calma.", icon: "utensils" },
      { title: "Para levar", description: "Peça e retire no balcão, sem espera longa.", icon: "shopping-bag" },
      { title: "Entrega", description: "Consulte a região de entrega e o tempo estimado.", icon: "truck" },
      { title: "Grupos e eventos", description: "Reserve para aniversários e encontros com amigos.", icon: "users" },
    ],
    cta: { headline: "Bateu a fome?", text: "Chame agora e veja as opções de hoje.", label: "Pedir pelo WhatsApp", target: "whatsapp" },
    contactHeading: "Endereço e contato",
    contactText: "Venha nos visitar ou faça seu pedido pelo telefone.",
    headerCta: "Fazer pedido",
    tagline: "Cozinha própria, para comer aqui ou levar.",
  },
  {
    id: "beleza",
    match: /salao|beleza|cabeleir|estetica|manicure|unha|depila|sobrancelha|barbear|barbeiro|tatua|tattoo|piercing|spa/,
    label: "Salão de beleza",
    themes: [
      { colors: light("#6d2e46", "#f3e6ea", "#a26769", "#fffbfa", "#f8eff0", "#2a1c22", "#65525a"), heading: "playfair-display", body: "raleway", radius: "lg", shadows: "soft" },
      { colors: light("#1e1e24", "#ece8e1", "#9a7b4f", "#fbfaf8", "#f2efe9", "#1e1e24", "#5b5852"), heading: "lora", body: "dm-sans", radius: "none", shadows: "none" },
    ],
    headlines: ["Cuidado e técnica para você sair do jeito que imaginou{cidade}", "Seu horário, do seu jeito{cidade}"],
    sub: "Escolha o serviço e agende pelo WhatsApp em poucos minutos.",
    heroImage: "Profissional finalizando atendimento no salão",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende{cidade} com hora marcada e atenção a cada detalhe. Fale com a equipe para escolher o serviço e o melhor horário.",
    aboutImage: "Ambiente do salão com cadeiras e espelhos",
    servicesHeading: "Serviços",
    servicesIntro: "Confirme valores e duração ao agendar.",
    items: [
      { title: "Cabelo", description: "Corte, escova, coloração e tratamentos.", icon: "scissors" },
      { title: "Unhas", description: "Manicure e pedicure com cuidado e higiene.", icon: "sparkles" },
      { title: "Estética", description: "Sobrancelhas, depilação e cuidados com a pele.", icon: "heart" },
      { title: "Dias especiais", description: "Produção para casamentos, formaturas e eventos.", icon: "star" },
    ],
    cta: { headline: "Garanta seu horário", text: "A agenda enche rápido nos fins de semana.", label: "Agendar horário", target: "whatsapp" },
    contactHeading: "Agende e venha nos visitar",
    contactText: "Atendimento com hora marcada.",
    headerCta: "Agendar horário",
    tagline: "Atendimento com hora marcada e atenção aos detalhes.",
  },
  {
    id: "saude",
    match: /odonto|dentist|clinica|medic|consultorio|fisio|psico|terapia|nutri|farmacia|drogaria|otica|oculos|laboratorio/,
    label: "Clínica",
    themes: [
      { colors: light("#0f5c6e", "#e3f0f2", "#2a9d8f", "#ffffff", "#f2f7f8", "#13262b", "#4a5f64"), heading: "dm-sans", body: "dm-sans", radius: "md", shadows: "soft" },
      { colors: light("#284b63", "#e7edf2", "#3c8d6b", "#fcfdfd", "#eef3f6", "#172532", "#4d5d6a"), heading: "source-serif-4", body: "source-sans-3", radius: "sm", shadows: "none" },
    ],
    headlines: ["Atendimento próximo e cuidadoso para a sua saúde{cidade}", "Cuidado com hora marcada e sem complicação{cidade}"],
    sub: "Tire suas dúvidas e marque sua consulta pelo WhatsApp ou telefone.",
    heroImage: "Consultório claro e organizado",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende{cidade} com escuta atenta e orientação clara em cada etapa. Entre em contato para saber sobre horários e formas de atendimento.",
    aboutImage: "Recepção da clínica",
    servicesHeading: "Como podemos ajudar",
    servicesIntro: "Confirme a disponibilidade de cada atendimento ao agendar.",
    items: [
      { title: "Consultas", description: "Avaliação e orientação com hora marcada.", icon: "stethoscope" },
      { title: "Acompanhamento", description: "Retornos para acompanhar a evolução do tratamento.", icon: "calendar" },
      { title: "Orientação", description: "Explicações claras sobre cada etapa do cuidado.", icon: "message-circle" },
      { title: "Agendamento fácil", description: "Marque pelo WhatsApp ou telefone.", icon: "phone" },
    ],
    cta: { headline: "Marque seu horário", text: "Fale com a recepção e escolha o melhor dia para você.", label: "Agendar consulta", target: "whatsapp" },
    contactHeading: "Contato e endereço",
    contactText: "Atendimento com hora marcada.",
    headerCta: "Agendar consulta",
    tagline: "Cuidado próximo, com hora marcada.",
  },
  {
    id: "pet",
    match: /\bpet\b|petshop|pet shop|banho e tosa|veterin/,
    label: "Pet shop",
    themes: [
      { colors: light("#2d6a4f", "#e7f2ec", "#e76f51", "#fffefb", "#f3f7f1", "#1b2a22", "#4f6257"), heading: "nunito", body: "nunito", radius: "lg", shadows: "soft" },
      { colors: light("#3d405b", "#eceef4", "#e07a5f", "#ffffff", "#f4f4f8", "#20212e", "#565a70"), heading: "work-sans", body: "work-sans", radius: "full", shadows: "soft" },
    ],
    headlines: ["Cuidado e carinho para o seu pet{cidade}", "Banho, tosa e tudo que o seu bicho precisa{cidade}"],
    sub: "Agende banho e tosa ou chame para saber dos produtos disponíveis.",
    heroImage: "Cachorro feliz depois do banho",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} cuida de cães e gatos{cidade} com atenção e paciência. Fale com a equipe para agendar ou tirar dúvidas.",
    aboutImage: "Equipe atendendo um cachorro",
    servicesHeading: "Serviços para o seu pet",
    servicesIntro: "Confirme horários e valores pelo WhatsApp.",
    items: [
      { title: "Banho e tosa", description: "Higiene e tosa com produtos adequados a cada pelagem.", icon: "paw" },
      { title: "Rações e petiscos", description: "Alimentação para cães e gatos de todas as idades.", icon: "shopping-bag" },
      { title: "Acessórios", description: "Coleiras, caminhas e brinquedos.", icon: "heart" },
      { title: "Leva e traz", description: "Consulte a disponibilidade para a sua região.", icon: "truck" },
    ],
    cta: { headline: "Hora do banho?", text: "Escolha o dia e a gente cuida do resto.", label: "Agendar banho", target: "whatsapp" },
    contactHeading: "Fale com a gente",
    contactText: "Agendamentos e dúvidas pelo WhatsApp ou telefone.",
    headerCta: "Agendar banho",
    tagline: "Cuidado e carinho para cães e gatos.",
  },
  {
    id: "fitness",
    match: /academia|crossfit|pilates|musculacao|treino|luta|jiu|yoga|danca|natacao/,
    label: "Academia",
    themes: [
      { colors: light("#c1121f", "#f1eceb", "#003049", "#ffffff", "#f3f1f0", "#121212", "#4f4b4a"), heading: "oswald", body: "work-sans", radius: "sm", shadows: "none" },
      { colors: light("#1d4e89", "#e8eef6", "#f26419", "#fbfcfe", "#eef2f8", "#0f1a2a", "#4a5668"), heading: "oswald", body: "source-sans-3", radius: "none", shadows: "none" },
    ],
    headlines: ["Treine com acompanhamento e no seu ritmo{cidade}", "Comece a treinar esta semana{cidade}"],
    sub: "Chame para conhecer os planos e agendar uma aula experimental.",
    heroImage: "Pessoas treinando em área de musculação",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} recebe alunos{cidade} de todos os níveis, do primeiro treino ao avançado. Fale com a equipe para conhecer a estrutura e os horários.",
    aboutImage: "Área de treino com equipamentos",
    servicesHeading: "Modalidades",
    servicesIntro: "Confirme horários e turmas disponíveis.",
    items: [
      { title: "Musculação", description: "Treino orientado para força e condicionamento.", icon: "dumbbell" },
      { title: "Aulas coletivas", description: "Turmas em horários variados durante a semana.", icon: "users" },
      { title: "Acompanhamento", description: "Ajuste de treino conforme o seu objetivo.", icon: "award" },
      { title: "Horários flexíveis", description: "Consulte o funcionamento e escolha o melhor horário.", icon: "clock" },
    ],
    cta: { headline: "Pronto para começar?", text: "Agende uma visita e conheça a academia.", label: "Agendar visita", target: "whatsapp" },
    contactHeading: "Venha conhecer",
    contactText: "Tire dúvidas sobre planos e horários.",
    headerCta: "Agendar visita",
    tagline: "Treino orientado, do primeiro dia ao avançado.",
  },
  {
    id: "automotivo",
    match: /oficina|mecanic|auto ?center|autopecas|auto pecas|pneu|funilaria|lava ?rapido|lava ?jato|estetica automotiva|autoescola|auto escola/,
    label: "Oficina mecânica",
    themes: [
      { colors: light("#1b3a5c", "#e6ebf1", "#e09f3e", "#ffffff", "#f1f3f5", "#121a24", "#4b5563"), heading: "oswald", body: "source-sans-3", radius: "none", shadows: "none" },
      { colors: light("#2b2d42", "#ebecef", "#d62828", "#fcfcfc", "#f0f0f2", "#16171f", "#50525f"), heading: "oswald", body: "work-sans", radius: "sm", shadows: "none" },
    ],
    headlines: ["Seu carro em boas mãos{cidade}", "Diagnóstico claro e serviço bem feito{cidade}"],
    sub: "Chame no WhatsApp, descreva o problema e agende uma avaliação.",
    heroImage: "Mecânico trabalhando em um carro no elevador",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende motoristas{cidade} com explicação clara do que precisa ser feito antes de começar o serviço. Fale com a equipe para agendar.",
    aboutImage: "Oficina organizada com ferramentas",
    servicesHeading: "Serviços",
    servicesIntro: "Confirme prazos e valores na avaliação.",
    items: [
      { title: "Revisão", description: "Checagem dos itens principais para rodar com segurança.", icon: "wrench" },
      { title: "Freios e suspensão", description: "Avaliação e troca de peças quando necessário.", icon: "shield" },
      { title: "Diagnóstico", description: "Identificação do problema antes do orçamento.", icon: "check" },
      { title: "Agendamento", description: "Marque o melhor dia para deixar o carro.", icon: "calendar" },
    ],
    cta: { headline: "Barulho estranho no carro?", text: "Descreva o que está acontecendo e agende uma avaliação.", label: "Pedir orçamento", target: "whatsapp" },
    contactHeading: "Endereço e contato",
    contactText: "Agende sua avaliação ou tire dúvidas.",
    headerCta: "Pedir orçamento",
    tagline: "Serviço explicado antes de começar.",
  },
  {
    id: "profissional",
    match: /advoca|advogad|juridic|contab|contador|arquitet|imobili|imoveis|corretor|consultor|seguro/,
    label: "Escritório",
    themes: [
      { colors: light("#1f2a44", "#e9ebf0", "#a8845b", "#ffffff", "#f4f4f6", "#141a2b", "#4e5466"), heading: "source-serif-4", body: "source-sans-3", radius: "sm", shadows: "none" },
      { colors: light("#283d3b", "#e8eeec", "#b5838d", "#fdfdfc", "#f1f4f3", "#182423", "#4d5b59"), heading: "merriweather", body: "lato", radius: "none", shadows: "none" },
    ],
    headlines: ["Orientação clara para decidir com segurança{cidade}", "Atendimento próximo para o que você precisa resolver{cidade}"],
    sub: "Explique o seu caso e agende uma conversa inicial.",
    heroImage: "Mesa de reunião em escritório",
    aboutHeading: "Sobre o escritório",
    about: "A {nome} atende clientes{cidade} com atendimento direto e linguagem simples. Entre em contato para agendar uma conversa.",
    aboutImage: "Profissional em reunião com cliente",
    servicesHeading: "Áreas de atuação",
    servicesIntro: "Confirme na conversa inicial se o seu caso é atendido.",
    items: [
      { title: "Consultoria", description: "Análise da situação e orientação sobre os próximos passos.", icon: "briefcase" },
      { title: "Acompanhamento", description: "Suporte contínuo durante todo o processo.", icon: "calendar" },
      { title: "Documentação", description: "Revisão e organização dos documentos necessários.", icon: "check" },
      { title: "Atendimento online", description: "Reuniões por vídeo quando for mais prático.", icon: "message-circle" },
    ],
    cta: { headline: "Vamos conversar sobre o seu caso?", text: "Agende um primeiro contato e entenda as opções.", label: "Agendar conversa", target: "whatsapp" },
    contactHeading: "Contato",
    contactText: "Atendimento com hora marcada.",
    headerCta: "Agendar conversa",
    tagline: "Atendimento direto e linguagem simples.",
  },
  {
    id: "casa",
    match: /marcenaria|marceneiro|eletricista|encanador|hidraulica|construcao|ferrage|reforma|pintor|pintura|vidracaria|serralheria|moveis|decoracao|lavanderia|dedetiza|jardin/,
    label: "Serviços para casa",
    themes: [
      { colors: light("#3a5a40", "#e9efe6", "#bc6c25", "#fffefa", "#f3f4ee", "#1b241c", "#525a4f"), heading: "work-sans", body: "source-sans-3", radius: "sm", shadows: "none" },
      { colors: light("#264653", "#e6eef0", "#e9c46a", "#ffffff", "#f0f4f5", "#142228", "#4b5b61"), heading: "oswald", body: "lato", radius: "md", shadows: "soft" },
    ],
    headlines: ["Serviço bem feito na sua casa ou empresa{cidade}", "Resolva hoje o que está parado aí{cidade}"],
    sub: "Mande fotos pelo WhatsApp e receba um orçamento sem compromisso.",
    heroImage: "Profissional trabalhando em uma reforma",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende{cidade} com pontualidade e acabamento caprichado. Fale com a equipe, explique o que precisa e combine uma visita.",
    aboutImage: "Ferramentas organizadas em bancada",
    servicesHeading: "Serviços",
    servicesIntro: "O orçamento é feito depois de entender o que você precisa.",
    items: [
      { title: "Visita técnica", description: "Avaliação no local para entender o serviço.", icon: "home" },
      { title: "Orçamento claro", description: "Valores e prazos combinados antes de começar.", icon: "check" },
      { title: "Execução", description: "Serviço feito com cuidado e limpeza ao final.", icon: "wrench" },
      { title: "Garantia do serviço", description: "Combine as condições de garantia no orçamento.", icon: "shield" },
    ],
    cta: { headline: "Tem um serviço para fazer?", text: "Mande uma foto e a gente responde com o orçamento.", label: "Pedir orçamento", target: "whatsapp" },
    contactHeading: "Fale com a gente",
    contactText: "Orçamentos pelo WhatsApp ou telefone.",
    headerCta: "Pedir orçamento",
    tagline: "Pontualidade e acabamento caprichado.",
  },
  {
    id: "educacao",
    match: /escola|colegio|curso|idioma|ingles|reforco|creche|infantil/,
    label: "Escola",
    themes: [
      { colors: light("#2b4c7e", "#e7edf6", "#f2a541", "#ffffff", "#f1f5fa", "#16233a", "#4c5a70"), heading: "nunito", body: "nunito", radius: "lg", shadows: "soft" },
      { colors: light("#5a3e85", "#eee9f5", "#2a9d8f", "#fdfcff", "#f3f0f8", "#221a33", "#5a5068"), heading: "lora", body: "dm-sans", radius: "md", shadows: "soft" },
    ],
    headlines: ["Aprender com atenção e no ritmo de cada aluno{cidade}", "Matrículas abertas{cidade}"],
    sub: "Chame para conhecer as turmas, horários e agendar uma visita.",
    heroImage: "Sala de aula com alunos participando",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende alunos{cidade} com turmas acompanhadas de perto. Fale com a secretaria para conhecer a proposta e os horários.",
    aboutImage: "Professor orientando alunos",
    servicesHeading: "O que oferecemos",
    servicesIntro: "Confirme turmas e vagas com a secretaria.",
    items: [
      { title: "Turmas", description: "Grupos organizados por idade ou nível.", icon: "users" },
      { title: "Acompanhamento", description: "Retorno frequente sobre a evolução do aluno.", icon: "graduation-cap" },
      { title: "Horários", description: "Opções de turno para encaixar na sua rotina.", icon: "clock" },
      { title: "Visita", description: "Conheça o espaço antes de matricular.", icon: "home" },
    ],
    cta: { headline: "Quer conhecer a escola?", text: "Agende uma visita com a secretaria.", label: "Agendar visita", target: "whatsapp" },
    contactHeading: "Secretaria",
    contactText: "Informações sobre turmas, vagas e matrículas.",
    headerCta: "Agendar visita",
    tagline: "Turmas acompanhadas de perto.",
  },
  {
    id: "hospedagem",
    match: /hotel|pousada|hostel|hospedagem|motel|chale/,
    label: "Pousada",
    themes: [
      { colors: light("#1d5c63", "#e5f0ef", "#d4a373", "#fffdf8", "#f4f1ea", "#18292b", "#526063"), heading: "playfair-display", body: "lato", radius: "md", shadows: "soft" },
      { colors: light("#5c4033", "#efe8e2", "#6b9080", "#fffcf9", "#f5efe9", "#2a1f19", "#625650"), heading: "lora", body: "source-sans-3", radius: "sm", shadows: "none" },
    ],
    headlines: ["Descanse perto de tudo{cidade}", "Sua estadia tranquila{cidade}"],
    sub: "Consulte datas e reserve direto com a gente.",
    heroImage: "Quarto arrumado com cama de casal e janela",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} recebe hóspedes{cidade} com atendimento direto, sem intermediários. Chame para consultar datas e tipos de quarto.",
    aboutImage: "Área comum da hospedagem",
    servicesHeading: "Para a sua estadia",
    servicesIntro: "Confirme a disponibilidade ao reservar.",
    items: [
      { title: "Quartos", description: "Opções para casais, famílias e grupos.", icon: "home" },
      { title: "Café da manhã", description: "Consulte se está incluso na sua tarifa.", icon: "coffee" },
      { title: "Localização", description: "Veja no mapa a distância dos pontos que você quer visitar.", icon: "map-pin" },
      { title: "Reserva direta", description: "Combine datas e pagamento direto com a recepção.", icon: "calendar" },
    ],
    cta: { headline: "Já tem data para viajar?", text: "Consulte a disponibilidade e garanta seu quarto.", label: "Consultar datas", target: "whatsapp" },
    contactHeading: "Reservas",
    contactText: "Atendimento direto com a recepção.",
    headerCta: "Consultar datas",
    tagline: "Reserva direta, atendimento próximo.",
  },
  {
    id: "loja",
    match: /loja|roupa|moda|boutique|calcado|sapat|joalher|joia|relojo|floricult|flores|papelaria|grafica|copiadora|celular|eletronic|informatica|presente|mercado|mercearia|hortifruti|quitanda|material/,
    label: "Loja",
    themes: [
      { colors: light("#1f1f1f", "#efece7", "#c44536", "#fdfcfa", "#f3f1ec", "#1f1f1f", "#56534e"), heading: "dm-sans", body: "dm-sans", radius: "none", shadows: "none" },
      { colors: light("#155263", "#e6eff1", "#ff6f3c", "#ffffff", "#f0f5f6", "#122a31", "#4b5e63"), heading: "montserrat", body: "lora", radius: "md", shadows: "soft" },
    ],
    headlines: ["Encontre o que você procura{cidade}", "Passe na loja ou peça pelo WhatsApp{cidade}"],
    sub: "Chame para consultar produtos, disponibilidade e formas de pagamento.",
    heroImage: "Vitrine da loja com produtos organizados",
    aboutHeading: "Sobre a {nome}",
    about: "A {nome} atende{cidade} com atendimento próximo e ajuda na hora de escolher. Fale com a equipe para consultar produtos e disponibilidade.",
    aboutImage: "Interior da loja",
    servicesHeading: "Como comprar",
    servicesIntro: "Escolha o jeito mais prático para você.",
    items: [
      { title: "Na loja", description: "Venha ver os produtos de perto.", icon: "shopping-bag" },
      { title: "Pelo WhatsApp", description: "Consulte disponibilidade e reserve.", icon: "whatsapp" },
      { title: "Retirada", description: "Peça antes e retire sem espera.", icon: "clock" },
      { title: "Entrega", description: "Consulte a entrega para o seu bairro.", icon: "truck" },
    ],
    cta: { headline: "Procurando algo específico?", text: "Mande uma mensagem e a gente verifica para você.", label: "Consultar produto", target: "whatsapp" },
    contactHeading: "Visite a loja",
    contactText: "Atendimento na loja e pelo WhatsApp.",
    headerCta: "Consultar produto",
    tagline: "Atendimento próximo, na loja e pelo WhatsApp.",
  },
]

const GENERIC: Preset = {
  id: "geral",
  match: /$^/,
  label: "Negócio local",
  themes: [
    { colors: light("#22577a", "#e6eff4", "#38a3a5", "#ffffff", "#f2f6f8", "#14232e", "#4b5b66"), heading: "work-sans", body: "source-sans-3", radius: "md", shadows: "soft" },
    { colors: light("#4a4e69", "#ecebf1", "#c9ada7", "#fdfcfd", "#f3f2f6", "#1f2030", "#55586b"), heading: "lora", body: "dm-sans", radius: "sm", shadows: "none" },
  ],
  headlines: ["Atendimento próximo e sem complicação{cidade}", "Fale com quem resolve{cidade}"],
  sub: "Chame no WhatsApp ou ligue para tirar dúvidas e combinar o atendimento.",
  heroImage: "Fachada do estabelecimento",
  aboutHeading: "Sobre a {nome}",
  about: "A {nome} atende clientes{cidade} com atenção e agilidade. Entre em contato para saber como podemos ajudar.",
  aboutImage: "Equipe no local de atendimento",
  servicesHeading: "Como atendemos",
  servicesIntro: "Confirme detalhes e valores no contato.",
  items: [
    { title: "Atendimento pessoal", description: "Converse direto com a equipe.", icon: "users" },
    { title: "Resposta rápida", description: "Chame no WhatsApp e tire suas dúvidas.", icon: "message-circle" },
    { title: "Horário combinado", description: "Marque o melhor horário para você.", icon: "clock" },
  ],
  cta: { headline: "Vamos conversar?", text: "Conte o que você precisa e a gente responde.", label: "Chamar no WhatsApp", target: "whatsapp" },
  contactHeading: "Contato",
  contactText: "Fale com a gente pelos canais abaixo.",
  headerCta: "Entrar em contato",
  tagline: "Atendimento próximo e sem complicação.",
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

/** Modelo do segmento do lead (pela categoria e pelo nicho). */
export function starterPresetFor(lead: Pick<StarterLead, "category" | "niche" | "name">): Preset {
  const text = normalize([lead.niche, lead.category].filter(Boolean).join(" "))
  return STARTER_PRESETS.find((p) => p.match.test(text)) ?? STARTER_PRESETS.find((p) => p.match.test(normalize(lead.name))) ?? GENERIC
}

/** Modelos que combinam com cada segmento, do mais indicado ao menos. */
const RECOMMENDED: Record<string, readonly StarterTemplateId[]> = {
  padaria: ["acolhedor", "pop", "natural", "editorial"],
  restaurante: ["panorama", "acolhedor", "luxo", "romantico"],
  beleza: ["romantico", "vitrine", "sereno", "atelie"],
  saude: ["vitrine", "clinico", "natural", "minimal"],
  pet: ["pop", "natural", "vibrante", "acolhedor"],
  fitness: ["industrial", "neon", "vibrante", "brutalista"],
  automotivo: ["industrial", "noturno", "corporativo", "suico"],
  profissional: ["corporativo", "editorial", "romantico", "suico"],
  casa: ["industrial", "corporativo", "natural", "minimal"],
  educacao: ["clinico", "pop", "tech", "vibrante"],
  hospedagem: ["panorama", "romantico", "sereno", "luxo"],
  loja: ["minimal", "pop", "vidro", "atelie"],
  geral: ["minimal", "corporativo", "vidro", "editorial"],
}

/** Segmento do lead e os modelos recomendados para ele (vários, em ordem). */
export function recommendedTemplates(lead: Pick<StarterLead, "category" | "niche" | "name">): { segment: string; ids: StarterTemplateId[] } {
  const preset = starterPresetFor(lead)
  return { segment: preset.id === "geral" ? "negócios locais" : preset.label.toLowerCase(), ids: [...(RECOMMENDED[preset.id] ?? RECOMMENDED.geral ?? [])] }
}

/** Hash estável (FNV-1a) para escolher a variante pelo nome do lead. */
function variantOf(name: string): 0 | 1 {
  let h = 0x811c9dc5
  for (const ch of normalize(name)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193)
  return ((h >>> 0) % 2) as 0 | 1
}

const clip = (v: string | null | undefined, max: number) => {
  const t = v?.trim()
  return t ? t.slice(0, max) : undefined
}

function businessOf(lead: StarterLead): SiteDocument["business"] {
  const business: SiteDocument["business"] = { name: lead.name.trim().slice(0, 120) }
  const email = z.email().max(254).safeParse(lead.email?.trim())
  const fields = { category: clip(lead.category, 120), phone: clip(lead.phone_display, 40), address: clip(lead.address, 400), city: clip(lead.city, 120), state: clip(lead.state, 80) }
  for (const [k, v] of Object.entries(fields)) if (v) (business as Record<string, string>)[k] = v
  if (email.success) business.email = email.data
  return business
}

/** Sem telefone não há WhatsApp: reescreve as menções nos textos do modelo. */
const NO_PHONE_REWRITES: [RegExp, string][] = [
  [/Chame no WhatsApp ou ligue para/g, "Fale com a gente para"],
  [/Chame no WhatsApp/g, "Fale com a gente"],
  [/Mande fotos pelo WhatsApp e/g, "Mande fotos e"],
  [/ na loja e pelo WhatsApp/g, " na loja"],
  [/ou peça pelo WhatsApp/g, "ou fale com a gente"],
  [/pelo WhatsApp ou telefone/g, "com a nossa equipe"],
  [/ pelo WhatsApp/g, " com a equipe"],
]

function withoutWhatsApp(p: Preset): Preset {
  const t = (v: string) => NO_PHONE_REWRITES.reduce((acc, [re, to]) => acc.replace(re, to), v)
  return {
    ...p,
    headlines: [t(p.headlines[0]), t(p.headlines[1])],
    sub: t(p.sub),
    about: t(p.about),
    servicesIntro: t(p.servicesIntro),
    items: p.items.filter((i) => i.icon !== "whatsapp").map((i) => ({ ...i, description: t(i.description) })),
    cta: { ...p.cta, text: t(p.cta.text) },
    contactText: t(p.contactText),
    tagline: t(p.tagline),
  }
}

/** Ajusta texto ao limite cortando na última palavra inteira. */
function fit(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:\s]+$/, "")}…`
}

function fill(template: string, name: string, city: string | undefined, max: number): string {
  const withCity = template.replaceAll("{nome}", name).replaceAll("{cidade}", city ? ` em ${city}` : "")
  if (withCity.length <= max) return withCity
  return fit(template.replaceAll("{nome}", name).replaceAll("{cidade}", ""), max)
}

/** Buscas em inglês no banco de imagens licenciado, por modelo (fotos e vídeo do hero). */
const STARTER_MEDIA: Record<string, { keywords: string[]; video: string }> = {
  padaria: { keywords: ["artisan bakery", "fresh bread"], video: "baker kneading dough" },
  restaurante: { keywords: ["restaurant dish", "chef plating"], video: "chef cooking kitchen" },
  beleza: { keywords: ["beauty salon", "hairdresser"], video: "hairdresser styling hair" },
  saude: { keywords: ["modern clinic", "doctor consultation"], video: "modern clinic interior" },
  pet: { keywords: ["dog grooming", "happy dog"], video: "dog grooming" },
  fitness: { keywords: ["gym workout", "fitness training"], video: "gym workout training" },
  automotivo: { keywords: ["car mechanic", "auto repair shop"], video: "mechanic repairing car" },
  profissional: { keywords: ["modern office", "business meeting"], video: "office team meeting" },
  casa: { keywords: ["home renovation", "house painting"], video: "home renovation work" },
  educacao: { keywords: ["classroom students", "teacher class"], video: "students classroom" },
  hospedagem: { keywords: ["boutique hotel room", "hotel lobby"], video: "hotel room morning" },
  loja: { keywords: ["boutique store", "retail shop"], video: "boutique store shopping" },
}

/** Fotos da galeria dos modelos premium (só entra no site se todas forem encontradas). */
const STARTER_GALLERY: Record<string, [string, string, string]> = {
  padaria: ["Pães artesanais sobre a bancada", "Vitrine de doces e bolos", "Xícara de café com croissant"],
  restaurante: ["Prato principal bem servido", "Mesa posta para o jantar", "Cozinheiro finalizando um prato"],
  beleza: ["Corte de cabelo sendo finalizado", "Bancada com produtos de beleza", "Cliente relaxando no salão"],
  saude: ["Recepção clara e organizada", "Consultório com equipamentos", "Profissional atendendo paciente"],
  pet: ["Cachorro após o banho e tosa", "Gato descansando", "Produtos para pets na prateleira"],
  fitness: ["Pessoa treinando com pesos", "Aula em grupo na academia", "Equipamentos de treino"],
  automotivo: ["Mecânico trabalhando no motor", "Carro no elevador da oficina", "Ferramentas organizadas na parede"],
  profissional: ["Reunião de trabalho em escritório", "Mesa de trabalho com notebook", "Aperto de mãos entre profissionais"],
  casa: ["Ambiente reformado e iluminado", "Profissional pintando parede", "Ferramentas de obra"],
  educacao: ["Alunos estudando juntos", "Sala de aula organizada", "Livros e cadernos sobre a mesa"],
  hospedagem: ["Quarto aconchegante com cama arrumada", "Café da manhã servido", "Área comum do hotel"],
  loja: ["Vitrine da loja", "Produtos expostos nas prateleiras", "Cliente escolhendo produtos"],
}
const GENERIC_GALLERY: [string, string, string] = ["Equipe atendendo cliente", "Ambiente de trabalho organizado", "Detalhe do trabalho realizado"]

function galleryOf(preset: Preset): [string, string, string] {
  return STARTER_GALLERY[preset.id] ?? GENERIC_GALLERY
}

/** O que buscar no banco de imagens para o modelo pronto deste lead. */
export function starterMediaRequest(
  lead: StarterLead,
  templateId?: StarterTemplateId,
  reference?: VisualReference,
): { descriptions: string[]; keywords: string[]; videoQuery?: string } {
  const preset = starterPresetFor(lead)
  const media = STARTER_MEDIA[preset.id]
  const plan = (reference ? templateFromReference(reference) : starterTemplate(templateId)).plan
  const video = plan ? plan.heroVideo : variantOf(lead.name) === 1
  return {
    descriptions: [preset.heroImage, preset.aboutImage, ...(plan ? galleryOf(preset) : [])],
    keywords: media?.keywords ?? ["small business", "storefront"],
    ...(video && media ? { videoQuery: media.video } : {}),
  }
}

type Section = { kind: SectionKind; content: SectionContent<SectionKind>; variant?: string }

/** "Como funciona": etapas do atendimento, sem prometer prazos, preços ou resultados. */
function howItWorks(hasPhone: boolean): SectionContent<"benefits"> {
  return {
    heading: "Como funciona",
    intro: "Do primeiro contato ao atendimento, sem complicação.",
    items: [
      {
        title: "Fale com a gente",
        description: hasPhone ? "Chame no WhatsApp ou ligue e conte o que você precisa." : "Use os contatos desta página e conte o que você precisa.",
        icon: "message-circle",
      },
      { title: "Combine os detalhes", description: "A equipe tira suas dúvidas e ajusta tudo ao que você procura.", icon: "calendar" },
      { title: "Tudo pronto", description: "Com tudo combinado, você é atendido no dia e do jeito acertados.", icon: "check" },
    ],
  }
}

/** Perguntas frequentes só com respostas que dependem dos dados reais do lead. */
function faqOf(business: SiteDocument["business"], preset: Preset, hasPhone: boolean): SectionContent<"faq"> {
  const channel = hasPhone
    ? `Chame no WhatsApp ou ligue para ${business.phone ?? ""}.`
    : business.email
      ? `Envie um e-mail para ${business.email}.`
      : "Use os contatos desta página."
  const offer = preset.items.slice(0, 4).map((i) => i.title.toLowerCase())
  const list = offer.length > 1 ? `${offer.slice(0, -1).join(", ")} e ${offer.at(-1) ?? ""}` : (offer[0] ?? "")
  const where = [business.address, business.city && business.state ? `${business.city} - ${business.state}` : business.city].filter(Boolean).join(", ")
  return {
    heading: "Perguntas frequentes",
    items: [
      { question: "Como falo com a equipe?", answer: fit(`${channel} Respondemos assim que possível.`, 600) },
      { question: `O que a ${fit(business.name, 100)} oferece?`, answer: fit(`Entre as opções estão ${list}. Fale com a equipe para confirmar o que está disponível.`, 600) },
      ...(where ? [{ question: "Onde vocês ficam?", answer: fit(`Estamos em ${where}.`, 600) }] : []),
      { question: "Qual o horário de atendimento?", answer: "Os horários podem mudar em feriados e datas especiais. Confirme com a equipe antes de vir." },
    ],
  }
}

/**
 * Textos informados pelo próprio negócio: slogan, apresentação e serviços.
 * Os serviços ganham ícone e descrição do segmento (sem prometer preços).
 */
function withOwnTexts(preset: Preset, lead: StarterLead): Preset {
  const slogan = clip(lead.slogan, 200)
  const about = clip(lead.about, 600)
  const names = (lead.services ?? []).map((v) => clip(v, 80)).filter((v): v is string => Boolean(v)).slice(0, 8)
  const items =
    names.length >= 2
      ? names.map((title, i) => {
          const base = preset.items[i % preset.items.length]
          return { title, description: "Fale com a equipe para saber detalhes, valores e disponibilidade.", icon: base?.icon ?? "check" }
        })
      : preset.items
  return { ...preset, ...(slogan ? { sub: slogan } : {}), ...(about ? { about } : {}), items }
}

/** Layout do modelo pronto: duas composições distintas, ajustadas à fonte e às sombras do tema. */
function starterLayout(seed: ThemeSeed, variant: number): Layout {
  const headings: Layout["headings"] = seed.heading === "oswald" ? "uppercase" : "normal"
  if (variant === 0) {
    return { hero: "split", about: "image-left", features: "cards", cards: seed.shadows === "none" ? "bordered" : "elevated", header: "light", headings, rhythm: "alternate" }
  }
  // Imersivo com foto/vídeo quando houver mídia; sem ela, vira centered.
  return { hero: "immersive", about: "image-right", features: "list", cards: "flat", header: "dark", headings, rhythm: "contrast" }
}

/** Monta o site do lead a partir do modelo do segmento. Determinístico (exceto ids). */
export function buildStarterSite(
  lead: StarterLead,
  newId: () => string = defaultIdFactory(),
  media?: MediaLibrary,
  templateId?: StarterTemplateId,
  /** Estilo de um site de referência (substitui o modelo escolhido). */
  reference?: VisualReference,
): SiteDocument {
  const template = reference ? templateFromReference(reference) : starterTemplate(templateId)
  const plan = template.plan
  const business = businessOf(lead)
  const hasPhone = (business.phone?.replace(/\D/g, "").length ?? 0) >= 10
  const preset = withOwnTexts(hasPhone ? starterPresetFor(lead) : withoutWhatsApp(starterPresetFor(lead)), lead)
  const v = variantOf(lead.name)
  const seed = template.seed ?? preset.themes[v]
  const name = business.name
  const city = business.city
  const target = (t: CtaTarget): CtaTarget => ((t === "whatsapp" || t === "phone") && !hasPhone ? "contact" : t)
  const contactLabel = (label: string, t: CtaTarget) => (target(t) === "contact" && /whatsapp/i.test(label) ? "Ver contato" : label)

  const headings: Layout["headings"] = reference ? reference.layout.headings : seed.heading === "oswald" ? "uppercase" : "normal"
  const layout: Layout = template.layout ? { ...template.layout, headings } : starterLayout(seed, v)
  const ctx: ComposeContext = {
    business,
    rating: lead.rating != null && lead.ratings_count != null && lead.ratings_count > 0 ? { value: lead.rating, count: lead.ratings_count } : undefined,
    paths: new Set(["/"]),
    newId,
    layout,
    spacing: seed.spacing ?? "normal",
    shadows: seed.shadows,
    media,
  }

  const sections: { kind: SectionKind; content: SectionContent<SectionKind>; variant?: string }[] = [
    {
      kind: "hero",
      content: {
        eyebrow: city ? fit(business.state ? `${city} - ${business.state}` : city, 60) : "",
        headline: fill(preset.headlines[v], name, city, 90),
        subheadline: preset.sub,
        primaryCta: { label: contactLabel(preset.cta.label, preset.cta.target), target: target(preset.cta.target) },
        imageDescription: preset.heroImage,
        tags: preset.items.slice(0, 5).map((i) => fit(i.title, 40)),
        // Fotos do carrossel da abertura (usadas pelo modelo "carrossel de fotos").
        slides: [preset.aboutImage, ...galleryOf(preset)].slice(0, 4),
      },
    },
    {
      kind: "about",
      content: {
        heading: fill(preset.aboutHeading, name, city, 80),
        paragraphs: [fill(preset.about, name, city, 600)],
        highlights: [],
        imageDescription: preset.aboutImage,
      },
    },
    { kind: "services", content: { heading: preset.servicesHeading, intro: preset.servicesIntro, items: preset.items } },
    {
      kind: "cta",
      content: {
        headline: preset.cta.headline,
        text: preset.cta.text,
        cta: { label: contactLabel(preset.cta.label, preset.cta.target), target: target(preset.cta.target) },
      },
    },
    { kind: "contact", content: { heading: preset.contactHeading, text: preset.contactText, showForm: false } },
  ]

  if (plan) {
    const has = (description: string) => Boolean(media?.images[description])
    const [hero, about, services, cta, contact] = sections as [Section, Section, Section, Section, Section]
    hero.variant = plan.heroVideo && media?.heroVideo ? "video" : has(preset.heroImage) ? plan.hero[0] : plan.hero[1]
    about.variant = has(preset.aboutImage) ? plan.about[0] : plan.about[1]
    services.variant = plan.services
    cta.variant = media?.ctaImage ? plan.cta[0] : plan.cta[1]
    contact.variant = plan.contact
    const gallery = galleryOf(preset)
    const include = reference?.sections ?? { benefits: true, gallery: true, faq: true }
    sections.splice(
      3,
      0,
      ...(include.benefits ? [{ kind: "benefits" as const, variant: plan.benefits, content: howItWorks(hasPhone) }] : []),
      ...(include.gallery && gallery.every(has) ? [{ kind: "gallery" as const, variant: plan.gallery, content: { heading: "Inspirações", images: gallery.map((description) => ({ description })) } }] : []),
      ...(include.faq ? [{ kind: "faq" as const, variant: plan.faq, content: faqOf(business, preset, hasPhone) }] : []),
    )
    const tickerVariant = reference?.ticker ?? template.ticker
    if (tickerVariant) sections.splice(1, 0, { kind: "ticker", variant: tickerVariant, content: { items: tickerOf(preset, city) } })
  }

  const nodes = sections.map((s, i) => composeSection(s.kind, s.content, ctx, i === 0, s.variant ? { variant: s.variant } : {}))
  const label = business.category ?? preset.label
  const where = city ? ` em ${city}` : ""
  const title = fit(`${name} | ${label}${where}`, 60)
  const description = fit(`${preset.sub} ${name}${where}.`.replace(/\s+/g, " "), 160)
  const nav = [
    { label: "Sobre", href: "#sobre" },
    { label: preset.servicesHeading.length <= 20 ? preset.servicesHeading : "Serviços", href: "#servicos" },
    ...(plan && (reference?.sections.faq ?? true) ? [{ label: "Dúvidas", href: "#perguntas" }] : []),
    { label: "Contato", href: "#contato" },
  ]
  const headerCta = { label: hasPhone ? preset.headerCta : "Ver contato", target: target("whatsapp") }

  const colors = enforcePaletteContrast({
    border: "#e2e0db",
    onPrimary: "#ffffff",
    onSecondary: seed.colors.text,
    ...seed.colors,
  } as Palette)

  return {
    schemaVersion: SCHEMA_VERSION,
    language: "pt-BR",
    business,
    theme: {
      colors,
      typography: { heading: seed.heading, body: seed.body, scale: template.scale },
      radius: seed.radius,
      spacing: seed.spacing ?? "normal",
      shadows: seed.shadows,
      layout,
      ...(reference ? { motion: reference.motion, buttons: reference.buttons } : template.motion ? { motion: template.motion } : {}),
      ...(!reference && template.buttons ? { buttons: template.buttons } : {}),
      ...((reference?.look ?? template.look) ? { look: reference?.look ?? template.look } : {}),
    },
    globals: {
      header: withHeaderVariant(composeHeader(ctx, nav, headerCta), reference?.header ?? template.header),
      footer: composeFooter(ctx, nav, preset.tagline, defaultFooterTone(colors)),
    },
    pages: [
      {
        id: `p${newId()}`.slice(0, 40),
        path: "/",
        title: "Início",
        seo: { title, description },
        root: composePage(ctx, nodes),
      },
    ],
  }
}

/** Palavras da faixa animada: nomes dos serviços e a cidade (nada inventado). */
function tickerOf(preset: { items: { title: string }[]; label: string }, city: string | undefined): string[] {
  const words = [...preset.items.map((i) => i.title), ...(city ? [city] : []), preset.label]
    .map((w) => fit(w, 40))
    .filter((w, i, all) => w.length > 0 && all.indexOf(w) === i)
  while (words.length < 3) words.push(words[0] ?? "Atendimento")
  return words.slice(0, 12)
}

function withHeaderVariant(header: SiteNode, variant: VisualReference["header"] | undefined): SiteNode {
  if (!variant || header.type !== "header" || variant === "classic") return header
  return { ...header, props: { ...header.props, variant } }
}
