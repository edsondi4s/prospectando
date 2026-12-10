"use server"

import { z } from "zod"
import { failure, parseInput, success, type ActionResult } from "@/lib/action"
import { getCurrentUser } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export interface NotificationItem {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  createdAt: string
  read: boolean
}

const orgSchema = z.object({ orgId: uuidSchema })

/** Últimas notificações da organização (o banco filtra o que cada pessoa pode ver). */
export async function listNotificationsAction(input: unknown): Promise<ActionResult<{ items: NotificationItem[]; unread: number }>> {
  const parsed = parseInput(orgSchema, input)
  if (!parsed.ok) return parsed.result
  if (!(await getCurrentUser())) return failure("Sua sessão expirou.", { code: "unauthenticated" })
  const supabase = await createClient()
  const [{ data, error }, count] = await Promise.all([
    supabase.rpc("list_notifications", { p_org: parsed.data.orgId, p_limit: 40 }),
    supabase.rpc("unread_notifications_count", { p_org: parsed.data.orgId }),
  ])
  if (error || count.error) {
    logger.warn({ err: error ?? count.error }, "falha ao listar notificações")
    return failure("Não foi possível carregar as notificações.")
  }
  const items = (data ?? []).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, createdAt: n.created_at, read: n.read }))
  return success({ items, unread: count.data ?? 0 })
}

/** Só a contagem de não lidas (para o sino, consultada de tempos em tempos). */
export async function unreadNotificationsAction(input: unknown): Promise<ActionResult<{ unread: number }>> {
  const parsed = parseInput(orgSchema, input)
  if (!parsed.ok) return parsed.result
  if (!(await getCurrentUser())) return failure("Sua sessão expirou.", { code: "unauthenticated" })
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("unread_notifications_count", { p_org: parsed.data.orgId })
  if (error) return failure("Não foi possível carregar as notificações.")
  return success({ unread: data ?? 0 })
}

const markSchema = z.object({ orgId: uuidSchema, ids: z.array(uuidSchema).max(100).optional() })

export async function markNotificationsReadAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(markSchema, input)
  if (!parsed.ok) return parsed.result
  if (!(await getCurrentUser())) return failure("Sua sessão expirou.", { code: "unauthenticated" })
  const supabase = await createClient()
  const { error } = await supabase.rpc("mark_notifications_read", { p_org: parsed.data.orgId, p_ids: parsed.data.ids ?? null })
  if (error) return failure("Não foi possível marcar como lida.")
  return success(undefined)
}
