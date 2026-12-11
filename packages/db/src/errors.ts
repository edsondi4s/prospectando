/**
 * Mapeamento de erros do Postgres/PostgREST para códigos de domínio estáveis.
 * As funções SQL levantam exceções com HINT = código (ver migrations).
 */
export const DB_ERROR_MESSAGES = {
  unauthenticated: "Sua sessão expirou. Entre novamente.",
  forbidden: "Você não tem permissão para esta ação.",
  mfa_required: "Esta ação exige verificação em duas etapas (MFA).",
  not_found: "Registro não encontrado.",
  slug_taken: "Este identificador já está em uso.",
  org_limit: "Limite de organizações criadas atingido.",
  last_admin: "A organização precisa manter ao menos um administrador.",
  already_member: "Esta pessoa já é membro da organização.",
  invitation_limit: "Limite de convites pendentes atingido.",
  invitation_invalid: "Convite inválido ou revogado.",
  invitation_used: "Este convite já foi utilizado.",
  invitation_expired: "Este convite expirou. Solicite um novo.",
  invitation_not_pending: "Este convite não está mais pendente.",
  invitation_email_mismatch: "Este convite foi enviado para outro e-mail.",
  email_not_verified: "Confirme seu e-mail antes de continuar.",
  confirmation_mismatch: "A confirmação digitada não confere.",
  invalid_action: "Ação inválida.",
  invalid_metadata: "Dados inválidos.",
  invalid_position: "Posição inválida no quadro. Atualize a página e tente novamente.",
  quota_exceeded: "A quota mensal de prospecção da organização foi atingida.",
  ai_budget_exceeded: "O orçamento mensal de IA da organização foi atingido.",
  generation_active: "Já existe uma geração em andamento para este lead.",
  generation_not_active: "Esta geração não está mais em andamento.",
  generation_not_retryable: "Só é possível tentar novamente gerações que falharam ou foram canceladas.",
  invalid_model: "Modelo de IA inválido para esta geração.",
  share_link_limit: "Este protótipo já tem 20 links ativos. Revogue algum antes de criar outro.",
  guidelines_limit: "A organização já tem 30 diretrizes. Exclua alguma antes de criar outra.",
  guidelines_size_limit: "As diretrizes ativas passariam de 60 mil caracteres no total. Desative ou encurte alguma antes.",
  revision_conflict: "Outra pessoa salvou este site enquanto você editava. Recarregue para ver a versão mais recente.",
  invalid_integration: "Identificador de integração inválido para este provedor.",
  invalid_script: "Script inválido: confira o nome, o tamanho (até 20 mil caracteres) e as origens (somente https).",
  invalid_slug: "Endereço inválido: use de 3 a 40 letras minúsculas, números ou hífen (sem hífen no início ou no fim).",
  home_required: "O site precisa de uma página inicial para ser publicado.",
  subscription_required: "Este site só pode ser publicado depois que o cliente assinar e o pagamento for confirmado.",
  invalid_hostname: "Domínio inválido. Informe só o domínio, como www.seucliente.com.br.",
  domain_limit: "Este site já tem 5 domínios. Remova algum antes de adicionar outro.",
  domain_taken: "Este domínio já está ligado a outro site.",
  limit_reached: "Limite atingido: o catálogo aceita até 100 itens.",
  invalid_input: "Dados inválidos.",
  stage_limit: "Limite atingido: o pipeline aceita até 20 etapas.",
  protected_stage: "A etapa \"Novo lead\" é fixa: todo lead novo entra nela e ela fica sempre em primeiro.",
  target_required: "Esta etapa tem leads. Escolha para qual etapa eles serão movidos.",
  email_is_team: "Este e-mail é de alguém da equipe da agência. Use outro e-mail para o acesso de cliente.",
  already_invited: "Este e-mail já tem acesso a este site.",
  client_limit: "Limite atingido: até 10 pessoas com acesso por site.",
  not_published: "Publique o site antes de editar os textos e as fotos.",
  unknown: "Não foi possível concluir a operação. Tente novamente.",
} as const

export type DbErrorCode = keyof typeof DB_ERROR_MESSAGES

export interface PostgrestLikeError {
  code?: string | null
  message?: string | null
  hint?: string | null
  details?: string | null
}

export function toDbErrorCode(error: PostgrestLikeError | null | undefined): DbErrorCode {
  if (!error) return "unknown"
  const hint = error.hint ?? ""
  if (hint in DB_ERROR_MESSAGES) return hint as DbErrorCode
  if (error.code === "42501") return "forbidden"
  if (error.code === "PGRST116" || error.code === "P0002") return "not_found"
  if (error.code === "28000" || error.code === "PGRST301") return "unauthenticated"
  return "unknown"
}

export function dbErrorMessage(error: PostgrestLikeError | null | undefined): string {
  return DB_ERROR_MESSAGES[toDbErrorCode(error)]
}
