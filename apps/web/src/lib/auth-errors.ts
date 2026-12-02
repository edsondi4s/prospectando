/** Mensagens para códigos de erro do Supabase Auth (sem revelar se o e-mail existe). */
const MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed: "Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.",
  weak_password: "Senha fraca ou exposta em vazamentos conhecidos. Escolha outra.",
  same_password: "A nova senha deve ser diferente da atual.",
  over_email_send_rate_limit: "Muitos e-mails enviados. Aguarde alguns minutos.",
  over_request_rate_limit: "Muitas tentativas. Aguarde alguns minutos.",
  reauthentication_needed: "Por segurança, confirme o código enviado ao seu e-mail.",
  reauthentication_not_valid: "Código de confirmação inválido ou expirado.",
  insufficient_aal: "Esta ação exige verificação em duas etapas.",
  mfa_verification_failed: "Código inválido. Verifique o horário do seu dispositivo e tente novamente.",
  mfa_challenge_expired: "O desafio expirou. Tente novamente.",
  mfa_factor_name_conflict: "Já existe um autenticador com este nome.",
  otp_expired: "O link expirou. Solicite um novo.",
  session_not_found: "Sua sessão expirou. Entre novamente.",
  signup_disabled: "Novos cadastros estão temporariamente desativados.",
}

export function authErrorMessage(error: { code?: string | undefined; status?: number | undefined } | null | undefined): string {
  if (!error) return "Não foi possível concluir a operação."
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code] as string
  if (error.status === 429) return MESSAGES.over_request_rate_limit as string
  return "Não foi possível concluir a operação. Tente novamente."
}
