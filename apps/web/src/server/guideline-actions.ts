"use server"

import { GUIDELINE_LIMITS, GUIDELINE_SEGMENTS } from "@leadstudio/ai/guidelines"
import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Apenas administradores e gestores podem alterar as diretrizes.", { code: "forbidden" })

const saveSchema = z
  .object({
    orgId: uuidSchema,
    id: uuidSchema.nullable(),
    title: z.string().trim().min(1, "Informe um título.").max(GUIDELINE_LIMITS.title, `Use no máximo ${GUIDELINE_LIMITS.title} caracteres.`),
    description: z
      .string()
      .trim()
      .max(GUIDELINE_LIMITS.description, `Use no máximo ${GUIDELINE_LIMITS.description} caracteres.`)
      .default(""),
    content: z
      .string()
      .refine((v) => v.trim().length > 0, "Escreva a diretriz ou envie um arquivo.")
      .refine((v) => v.length <= GUIDELINE_LIMITS.content, `O texto passa de ${GUIDELINE_LIMITS.content.toLocaleString("pt-BR")} caracteres.`),
    segments: z.array(z.enum(GUIDELINE_SEGMENTS)).max(GUIDELINE_SEGMENTS.length).default([]),
    enabled: z.boolean().default(true),
    source: z.enum(["text", "file"]),
    sourceFilename: z
      .string()
      .trim()
      .max(GUIDELINE_LIMITS.filename)
      .regex(/^[^/\\<>:"|?*\u0000-\u001f]+\.(md|markdown|txt)$/i, "Arquivo deve ser .md, .markdown ou .txt.")
      .nullable()
      .default(null),
  })
  .refine((v) => v.source === "text" || v.id !== null || v.sourceFilename !== null, {
    path: ["sourceFilename"],
    message: "Informe o arquivo enviado.",
  })

function revalidate(slug: string) {
  revalidatePath(`/o/${slug}/settings/guidelines`)
}

export async function saveGuidelineAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(saveSchema, input)
  if (!parsed.ok) return parsed.result
  const d = parsed.data
  const ctx = await authorizeOrgAction(d.orgId, "guidelines.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("save_generation_guideline", {
    p_org: d.orgId,
    p_id: d.id,
    p_title: d.title,
    p_description: d.description || null,
    p_content: d.content,
    p_segments: d.segments,
    p_enabled: d.id ? null : d.enabled,
    p_source: d.source,
    p_source_filename: d.source === "file" ? d.sourceFilename : null,
  })
  if (error || !data) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidate(ctx.org.slug)
  return success({ id: data }, d.id ? "Diretriz atualizada." : "Diretriz criada.")
}

const toggleSchema = z.object({ orgId: uuidSchema, id: uuidSchema, enabled: z.boolean() })

export async function setGuidelineEnabledAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(toggleSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "guidelines.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.rpc("set_generation_guideline_enabled", { p_id: parsed.data.id, p_enabled: parsed.data.enabled })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidate(ctx.org.slug)
  return success(undefined, parsed.data.enabled ? "Diretriz ativada." : "Diretriz desativada.")
}

const deleteSchema = z.object({ orgId: uuidSchema, id: uuidSchema })

export async function deleteGuidelineAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(deleteSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "guidelines.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.rpc("delete_generation_guideline", { p_id: parsed.data.id })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidate(ctx.org.slug)
  return success(undefined, "Diretriz excluída.")
}
