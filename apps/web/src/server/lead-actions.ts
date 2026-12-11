"use server"

import { computeOpportunityScore } from "@leadstudio/core/scoring"
import { dbErrorMessage } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import {
  leadFormSchema,
  noteSchema,
  reminderSchema,
  stageNameSchema,
  tagColorSchema,
  tagNameSchema,
  type LeadFormValues,
} from "@/lib/lead-validation"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { SITE_ASSETS_BUCKET } from "@/lib/site-assets"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })
const NOT_FOUND = failure("Lead não encontrado.", { code: "not_found" })

type Permission = Parameters<typeof authorizeOrgAction>[1]

/** Autoriza (papel + MFA), aplica rate limit e devolve o contexto. */
async function guard(orgId: string, permission: Permission) {
  const ctx = await authorizeOrgAction(orgId, permission)
  if (!ctx) return { ok: false as const, result: FORBIDDEN }
  if (!(await checkRateLimit("mutation", ctx.user.id))) return { ok: false as const, result: RATE_LIMITED }
  return { ok: true as const, ctx, supabase: await createClient() }
}

function revalidateOrg(slug: string) {
  revalidatePath(`/o/${slug}`, "layout")
}

function leadColumns(values: LeadFormValues) {
  const score = computeOpportunityScore({
    websiteUrl: values.websiteUrl,
    hasPhone: values.phone.e164 !== null,
    hasEmail: values.email !== null,
    hasAddress: values.address !== null,
  })
  return {
    name: values.name,
    niche: values.niche,
    category: values.category,
    website_url: values.websiteUrl,
    phone_e164: values.phone.e164,
    phone_display: values.phone.display,
    email: values.email,
    address: values.address,
    city: values.city,
    state: values.state,
    do_not_contact: values.doNotContact,
    opportunity_score: score.score,
    score_breakdown: score.breakdown.map((f) => ({ ...f })),
    score_version: score.version,
  }
}

// --- Leads -------------------------------------------------------------------------

const createLeadSchema = z.object({ orgId: uuidSchema, values: leadFormSchema })

export async function createLeadAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(createLeadSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result

  const { data, error } = await g.supabase
    .from("leads")
    .insert({
      organization_id: parsed.data.orgId,
      source: "manual",
      owner_id: g.ctx.org.role === "sales" ? g.ctx.user.id : null,
      ...leadColumns(parsed.data.values),
    })
    .select("id")
    .single()
  if (error || !data) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success({ id: data.id }, "Lead criado.")
}

const updateLeadSchema = z.object({ orgId: uuidSchema, leadId: uuidSchema, values: leadFormSchema })

export async function updateLeadAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(updateLeadSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result

  const { data: current } = await g.supabase
    .from("leads")
    .select("id")
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.leadId)
    .maybeSingle()
  if (!current) return NOT_FOUND

  const { data, error } = await g.supabase
    .from("leads")
    .update(leadColumns(parsed.data.values))
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.leadId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return NOT_FOUND
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Lead atualizado.")
}

const ownerSchema = z.object({ orgId: uuidSchema, leadId: uuidSchema, ownerId: uuidSchema.nullable() })

export async function setLeadOwnerAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(ownerSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.assign")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("leads")
    .update({ owner_id: parsed.data.ownerId })
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.leadId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return NOT_FOUND
  revalidateOrg(g.ctx.org.slug)
  return success(null, parsed.data.ownerId ? "Responsável atualizado." : "Responsável removido.")
}

const leadRefSchema = z.object({ orgId: uuidSchema, leadId: uuidSchema })

async function setDeleted(input: unknown, deleted: boolean): Promise<ActionResult<null>> {
  const parsed = parseInput(leadRefSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.delete")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("leads")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.leadId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return NOT_FOUND
  revalidateOrg(g.ctx.org.slug)
  return success(null, deleted ? "Lead movido para a lixeira." : "Lead restaurado.")
}

export async function deleteLeadAction(input: unknown) {
  return setDeleted(input, true)
}

export async function restoreLeadAction(input: unknown) {
  return setDeleted(input, false)
}

/**
 * Exclusão definitiva: remove o lead e todos os sites (protótipos) ligados a
 * ele, com páginas, versões, links e imagens. Os arquivos enviados ao Storage
 * são apagados depois (falha aqui só deixa arquivo órfão, nunca dado visível).
 */
export async function deleteLeadPermanentlyAction(input: unknown): Promise<ActionResult<{ prototypes: number }>> {
  const parsed = parseInput(leadRefSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.delete")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("delete_lead", { p_org: parsed.data.orgId, p_lead: parsed.data.leadId })
  if (error) return failure(dbErrorMessage(error))
  const row = data[0]
  if (!row) return NOT_FOUND
  if (row.asset_paths.length > 0) {
    const { error: storageError } = await g.supabase.storage.from(SITE_ASSETS_BUCKET).remove(row.asset_paths)
    if (storageError) logger.warn({ err: storageError, count: row.asset_paths.length }, "imagens do lead excluído não removidas")
  }
  revalidateOrg(g.ctx.org.slug)
  return success(
    { prototypes: row.prototypes },
    row.prototypes > 0
      ? `Lead excluído junto com ${row.prototypes === 1 ? "o site" : `${String(row.prototypes)} sites`}.`
      : "Lead excluído.",
  )
}

// --- Exclusão em lote ------------------------------------------------------------------

const bulkLeadsSchema = z.object({
  orgId: uuidSchema,
  leadIds: z.array(uuidSchema).min(1, "Selecione ao menos um lead.").max(100, "Selecione até 100 leads por vez."),
})

/** Remove do Storage as imagens dos sites excluídos (falha só deixa arquivo órfão). */
async function removeAssets(supabase: Awaited<ReturnType<typeof createClient>>, paths: string[]) {
  for (let i = 0; i < paths.length; i += 500) {
    const { error } = await supabase.storage.from(SITE_ASSETS_BUCKET).remove(paths.slice(i, i + 500))
    if (error) logger.warn({ err: error, count: paths.length }, "imagens de itens excluídos não removidas")
  }
}

/** Move vários leads para a lixeira (reversível; os sites continuam). */
export async function trashLeadsAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  const parsed = parseInput(bulkLeadsSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.delete")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("leads")
    .update({ deleted_at: new Date().toISOString() })
    .eq("organization_id", parsed.data.orgId)
    .in("id", parsed.data.leadIds)
    .is("deleted_at", null)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  const count = data.length
  if (count === 0) return NOT_FOUND
  revalidateOrg(g.ctx.org.slug)
  return success({ count }, count === 1 ? "1 lead movido para a lixeira." : `${String(count)} leads movidos para a lixeira.`)
}

/** Exclui definitivamente vários leads junto com os sites deles. */
export async function deleteLeadsPermanentlyAction(input: unknown): Promise<ActionResult<{ leads: number; prototypes: number }>> {
  const parsed = parseInput(bulkLeadsSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.delete")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("delete_leads", { p_org: parsed.data.orgId, p_leads: parsed.data.leadIds })
  if (error) return failure(dbErrorMessage(error))
  const row = data[0]
  if (!row) return NOT_FOUND
  await removeAssets(g.supabase, row.asset_paths)
  revalidateOrg(g.ctx.org.slug)
  const leads = row.leads === 1 ? "1 lead excluído" : `${String(row.leads)} leads excluídos`
  const sites = row.prototypes === 0 ? "" : row.prototypes === 1 ? " junto com 1 site" : ` junto com ${String(row.prototypes)} sites`
  return success({ leads: row.leads, prototypes: row.prototypes }, `${leads}${sites}.`)
}

// --- Notas --------------------------------------------------------------------------

const addNoteSchema = z.object({ orgId: uuidSchema, leadId: uuidSchema, body: noteSchema })

export async function addNoteAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(addNoteSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result
  const { error } = await g.supabase.from("lead_notes").insert({
    organization_id: parsed.data.orgId,
    lead_id: parsed.data.leadId,
    author_id: g.ctx.user.id,
    body: parsed.data.body,
  })
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Nota adicionada.")
}

const noteRefSchema = z.object({ orgId: uuidSchema, noteId: uuidSchema })

export async function deleteNoteAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(noteRefSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.read")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("lead_notes")
    .delete()
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.noteId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return FORBIDDEN
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Nota excluída.")
}

// --- Tags ----------------------------------------------------------------------------

const addTagSchema = z.object({
  orgId: uuidSchema,
  leadId: uuidSchema,
  name: tagNameSchema,
  color: tagColorSchema.default("neutral"),
})

/** Vincula a tag ao lead, criando-a se ainda não existir na organização. */
export async function addTagAction(input: unknown): Promise<ActionResult<{ tagId: string }>> {
  const parsed = parseInput(addTagSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result
  const { orgId, leadId, name, color } = parsed.data

  let { data: tag } = await g.supabase.from("tags").select("id").eq("organization_id", orgId).eq("name", name).maybeSingle()
  if (!tag) {
    const created = await g.supabase.from("tags").insert({ organization_id: orgId, name, color }).select("id").single()
    if (created.error || !created.data) return failure(dbErrorMessage(created.error))
    tag = created.data
  }
  const { error } = await g.supabase.from("lead_tags").upsert(
    { organization_id: orgId, lead_id: leadId, tag_id: tag.id },
    { onConflict: "lead_id,tag_id", ignoreDuplicates: true },
  )
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success({ tagId: tag.id })
}

const removeTagSchema = z.object({ orgId: uuidSchema, leadId: uuidSchema, tagId: uuidSchema })

export async function removeTagAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(removeTagSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result
  const { error } = await g.supabase
    .from("lead_tags")
    .delete()
    .eq("organization_id", parsed.data.orgId)
    .eq("lead_id", parsed.data.leadId)
    .eq("tag_id", parsed.data.tagId)
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success(null)
}

// --- Lembretes -------------------------------------------------------------------------

const createReminderSchema = reminderSchema.extend({
  orgId: uuidSchema,
  leadId: uuidSchema,
  userId: uuidSchema.optional(),
})

export async function createReminderAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(createReminderSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result
  const userId = parsed.data.userId ?? g.ctx.user.id
  if (userId !== g.ctx.user.id && g.ctx.org.role !== "admin" && g.ctx.org.role !== "manager") return FORBIDDEN
  const { error } = await g.supabase.from("reminders").insert({
    organization_id: parsed.data.orgId,
    lead_id: parsed.data.leadId,
    user_id: userId,
    remind_at: parsed.data.remindAt,
    note: parsed.data.note,
  })
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Lembrete criado.")
}

const toggleReminderSchema = z.object({ orgId: uuidSchema, reminderId: uuidSchema, done: z.boolean() })

export async function toggleReminderAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(toggleReminderSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.read")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("reminders")
    .update({ done_at: parsed.data.done ? new Date().toISOString() : null })
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.reminderId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return FORBIDDEN
  revalidateOrg(g.ctx.org.slug)
  return success(null, parsed.data.done ? "Lembrete concluído." : "Lembrete reaberto.")
}

// --- Pipeline ---------------------------------------------------------------------------

const moveCardSchema = z.object({
  orgId: uuidSchema,
  cardId: uuidSchema,
  stageId: uuidSchema,
  beforeId: uuidSchema.nullable(),
  afterId: uuidSchema.nullable(),
})

export async function moveCardAction(input: unknown): Promise<ActionResult<{ stageId: string; position: number }>> {
  const parsed = parseInput(moveCardSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "leads.write")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("move_pipeline_card", {
    p_card: parsed.data.cardId,
    p_stage: parsed.data.stageId,
    p_before: parsed.data.beforeId,
    p_after: parsed.data.afterId,
  })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error))
  revalidatePath(`/o/${g.ctx.org.slug}/leads`, "layout")
  revalidatePath(`/o/${g.ctx.org.slug}`, "page")
  return success({ stageId: row.stage_id, position: Number(row.position) })
}

const stageColorSchema = z.enum(["neutral", "primary", "success", "warning", "danger", "violet"])
const updateStageSchema = z.object({ orgId: uuidSchema, stageId: uuidSchema, name: stageNameSchema, color: stageColorSchema })

export async function updateStageAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(updateStageSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "org.manage")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase
    .from("pipeline_stages")
    .update({ name: parsed.data.name, color: parsed.data.color })
    .eq("organization_id", parsed.data.orgId)
    .eq("id", parsed.data.stageId)
    .select("id")
  if (error) return failure(dbErrorMessage(error))
  if (!data?.length) return FORBIDDEN
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Etapa atualizada.")
}

const createStageSchema = z.object({ orgId: uuidSchema, name: stageNameSchema, color: stageColorSchema })

export async function createStageAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(createStageSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "org.manage")
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("create_pipeline_stage", {
    p_org: parsed.data.orgId,
    p_name: parsed.data.name,
    p_color: parsed.data.color,
  })
  if (error || !data) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success({ id: data }, "Etapa criada.")
}

const deleteStageSchema = z.object({ orgId: uuidSchema, stageId: uuidSchema, targetId: uuidSchema.nullable() })

export async function deleteStageAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(deleteStageSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "org.manage")
  if (!g.ok) return g.result
  const { error } = await g.supabase.rpc("delete_pipeline_stage", { p_stage: parsed.data.stageId, p_target: parsed.data.targetId })
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Etapa excluída.")
}

const reorderStagesSchema = z.object({ orgId: uuidSchema, ids: z.array(uuidSchema).min(1).max(20) })

export async function reorderStagesAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(reorderStagesSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "org.manage")
  if (!g.ok) return g.result
  const { error } = await g.supabase.rpc("reorder_pipeline_stages", { p_org: parsed.data.orgId, p_ids: parsed.data.ids })
  if (error) return failure(dbErrorMessage(error))
  revalidateOrg(g.ctx.org.slug)
  return success(null, "Ordem das etapas salva.")
}
