import { GUIDELINE_SEGMENTS, type GuidelineSegment } from "@leadstudio/ai/guidelines"
import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { PageHeader } from "@leadstudio/ui/page-header"
import type { Metadata } from "next"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { GuidelinesManager, type GuidelineView } from "./guidelines-manager"

export const metadata: Metadata = { title: "Diretrizes de IA" }

const isSegment = (s: string): s is GuidelineSegment => (GUIDELINE_SEGMENTS as string[]).includes(s)

export default async function GuidelinesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug)
  const canManage = can(ctx.role, "guidelines.manage")
  const supabase = await createClient()

  const { data: rows, error } = await supabase
    .from("generation_guidelines")
    .select("id, title, description, content, segments, enabled, source, source_filename, updated_by, updated_at")
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: true })

  const authorIds = [...new Set((rows ?? []).map((r) => r.updated_by).filter((v): v is string => v !== null))]
  const { data: profiles } = authorIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", authorIds)
    : { data: [] as { id: string; full_name: string | null; email: string }[] }
  const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name?.trim() || p.email]))

  const guidelines: GuidelineView[] = (rows ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    content: r.content,
    segments: r.segments.filter(isSegment),
    enabled: r.enabled,
    source: r.source,
    sourceFilename: r.source_filename,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by ? (names.get(r.updated_by) ?? null) : null,
  }))

  return (
    <div className="grid gap-8 [&>*]:min-w-0">
      <PageHeader
        title="Diretrizes de IA"
        description="Orientações e skills (.md) que a IA segue ao criar protótipos: estilo visual, tom de voz, estrutura das páginas. Valem para as próximas gerações por IA; o modelo pronto não usa diretrizes."
      />
      <Alert>
        As diretrizes nunca passam por cima das regras fixas: a IA não inventa dados do negócio, usa só informações reais do lead e mantém
        contraste e acessibilidade. Diretrizes longas aumentam o custo de cada geração.
      </Alert>
      {error ? (
        <Alert tone="danger">Não foi possível carregar as diretrizes. Atualize a página.</Alert>
      ) : (
        <GuidelinesManager orgId={ctx.org.id} canManage={canManage} guidelines={guidelines} />
      )}
    </div>
  )
}
