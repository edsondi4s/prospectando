import { can } from "@leadstudio/security"
import { Button } from "@leadstudio/ui/button"
import { PageHeader } from "@leadstudio/ui/page-header"
import { List } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { PipelineBoard, type BoardCard, type BoardStage } from "@/components/pipeline/board"
import { requireOrg } from "@/lib/auth"
import { getMembers, getStages } from "@/lib/leads"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Pipeline" }

/** Cartões carregados por coluna; o restante fica acessível pela lista filtrada. */
const CARDS_PER_STAGE = 100

export default async function PipelinePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  const supabase = await createClient()
  const [stages, members] = await Promise.all([getStages(ctx.org.id), getMembers(ctx.org.id)])
  const memberName = new Map(members.map((m) => [m.userId, m.name]))

  const results = await Promise.all(
    stages.map((stage) =>
      supabase
        .from("pipeline_cards")
        .select("id, stage_id, position, lead:leads!inner(id, name, niche, opportunity_score, has_website, owner_id)", {
          count: "exact",
        })
        .eq("organization_id", ctx.org.id)
        .eq("stage_id", stage.id)
        .is("lead.deleted_at", null)
        .order("position")
        .limit(CARDS_PER_STAGE),
    ),
  )
  if (results.some((r) => r.error)) throw new Error("Falha ao carregar o pipeline")

  const boardStages: BoardStage[] = stages.map((s, i) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    total: results[i]?.count ?? 0,
    fixed: s.kind === "new",
  }))
  const cards: BoardCard[] = results.flatMap((r) =>
    (r.data ?? []).map((c) => ({
      id: c.id,
      stageId: c.stage_id,
      leadId: c.lead.id,
      name: c.lead.name,
      niche: c.lead.niche,
      score: c.lead.opportunity_score,
      hasWebsite: c.lead.has_website,
      ownerName: c.lead.owner_id ? (memberName.get(c.lead.owner_id) ?? null) : null,
    })),
  )
  const canWrite = can(ctx.role, "leads.write")
  const canManageStages = can(ctx.role, "org.manage")

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Pipeline"
        description={
          canManageStages
            ? "Arraste os cartões entre as etapas. Use o menu de cada etapa para editar, mudar a ordem ou excluir, e a última coluna para criar uma nova."
            : canWrite
              ? "Arraste os cartões entre as etapas ou use o menu de cada cartão. Mudanças ficam no histórico do lead."
              : "Visualização do funil comercial. Seu papel permite apenas leitura."
        }
        actions={
          <Button asChild variant="secondary">
            <Link href={`/o/${ctx.org.slug}/leads`}>
              <List aria-hidden /> Ver como lista
            </Link>
          </Button>
        }
      />
      <PipelineBoard orgId={ctx.org.id} slug={ctx.org.slug} stages={boardStages} cards={cards} canWrite={canWrite} canManageStages={canManageStages} />
    </div>
  )
}
