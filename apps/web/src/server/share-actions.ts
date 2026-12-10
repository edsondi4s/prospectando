"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { appOrigin } from "@/lib/request-origin"
import { createShareLink } from "@/lib/share-links"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

const createSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  /** null = sem prazo. */
  days: z.union([z.literal(7), z.literal(30), z.null()]),
})

/**
 * Cria um link público do protótipo. Com SHARE_LINK_KEY, o token também é
 * guardado cifrado para a organização copiar o link de novo depois.
 */
export async function createShareLinkAction(input: unknown): Promise<ActionResult<{ url: string; expiresAt: string | null }>> {
  const parsed = parseInput(createSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const r = await createShareLink(supabase, parsed.data.prototypeId, parsed.data.days)
  if (!r.ok) return failure(dbErrorMessage(r.error), { code: toDbErrorCode(r.error) })

  revalidatePath(`/o/${ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  const origin = await appOrigin()
  return success({ url: `${origin}/p/${r.token}`, expiresAt: r.expiresAt }, "Link criado.")
}

const revokeSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema, linkId: uuidSchema })

export async function revokeShareLinkAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(revokeSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.rpc("revoke_prototype_share_link", { p_link: parsed.data.linkId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  return success(undefined, "Link revogado. Ele deixou de funcionar.")
}
