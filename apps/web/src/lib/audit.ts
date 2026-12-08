import "server-only"

import { type Json } from "@leadstudio/db"
import { logger } from "./logger"
import { type ServerSupabaseClient } from "./supabase/server"

export type AccountEvent =
  | "auth.signed_in"
  | "auth.signed_out"
  | "auth.password_changed"
  | "auth.password_reset"
  | "auth.mfa_enrolled"
  | "auth.mfa_unenrolled"
  | "auth.mfa_verified"
  | "auth.sessions_revoked"
  | "profile.updated"

/** Registra evento de conta. Falha de auditoria é logada e não interrompe o fluxo do usuário. */
export async function logAccountEvent(supabase: ServerSupabaseClient, action: AccountEvent, metadata: Json = {}) {
  const { error } = await supabase.rpc("log_account_event", { p_action: action, p_metadata: metadata })
  if (error) logger.error({ action, code: error.code }, "falha ao registrar auditoria de conta")
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "organization.created": "Organização criada",
  "organization.updated": "Organização atualizada",
  "organization.deleted": "Organização excluída",
  "invitation.created": "Convite enviado",
  "invitation.revoked": "Convite revogado",
  "invitation.accepted": "Convite aceito",
  "member.role_changed": "Papel alterado",
  "member.removed": "Membro removido",
  "member.left": "Membro saiu",
  "auth.signed_in": "Login",
  "auth.signed_out": "Logout",
  "auth.password_changed": "Senha alterada",
  "auth.password_reset": "Senha redefinida",
  "auth.mfa_enrolled": "MFA ativado",
  "auth.mfa_unenrolled": "MFA removido",
  "auth.mfa_verified": "MFA verificado",
  "auth.sessions_revoked": "Outras sessões encerradas",
  "auth.session_revoked": "Sessão encerrada",
  "profile.updated": "Perfil atualizado",
  "lead.deleted": "Lead excluído",
  "prototype.deleted": "Protótipo excluído",
  "prototype.billing_changed": "Cobrança do site alterada",
  "billing.account_linked": "Conta Stripe conectada",
  "billing.grace_changed": "Carência de pagamento alterada",
  "billing.plan_saved": "Plano de assinatura salvo",
  "proposal.template_saved": "Modelo de proposta salvo",
  "proposal.template_deleted": "Modelo de proposta excluído",
}
