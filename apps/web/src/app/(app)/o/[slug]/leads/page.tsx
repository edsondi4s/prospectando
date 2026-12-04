import { can } from "@leadstudio/security"
import { Avatar } from "@leadstudio/ui/avatar"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { ChevronLeft, ChevronRight, Globe, Radar, Users } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { RowCheckbox, SelectAllCheckbox, SelectionProvider } from "@/components/bulk-selection"
import { CreateLeadDialog } from "@/components/leads/create-lead-dialog"
import { ColorBadge, ScoreBadge } from "@/components/leads/lead-badges"
import { LeadBulkActions } from "@/components/leads/lead-bulk-actions"
import { LeadFilters } from "@/components/leads/lead-filters"
import { DeleteLeadButton } from "@/components/leads/lead-widgets"
import { requireOrg } from "@/lib/auth"
import { LEADS_PAGE_SIZE, leadListParamsSchema } from "@/lib/lead-validation"
import { getMembers, getStages, listLeads } from "@/lib/leads"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Leads" }

export default async function LeadsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  const raw = await searchParams
  const filters = leadListParamsSchema.parse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])))

  const [stages, members, { items, total }] = await Promise.all([
    getStages(ctx.org.id),
    getMembers(ctx.org.id),
    listLeads(ctx.org.id, ctx.user.id, filters),
  ])
  const stageById = new Map(stages.map((s) => [s.id, s]))
  const memberById = new Map(members.map((m) => [m.userId, m]))
  const pages = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE))
  const canWrite = can(ctx.role, "leads.write")
  const canProspect = can(ctx.role, "prospecting.run")
  const canDelete = can(ctx.role, "leads.delete")
  // Sites por lead (para avisar na exclusão que o site também sai).
  const sitesByLead = new Map<string, number>()
  if (canDelete && items.length > 0) {
    const supabase = await createClient()
    const { data: protos } = await supabase
      .from("prototypes")
      .select("lead_id")
      .eq("organization_id", ctx.org.id)
      .in("lead_id", items.map((l) => l.id))
    for (const p of protos ?? []) if (p.lead_id) sitesByLead.set(p.lead_id, (sitesByLead.get(p.lead_id) ?? 0) + 1)
  }
  const base = `/o/${ctx.org.slug}`

  const pageHref = (page: number) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string" && k !== "page") next.set(k, v)
    if (page > 1) next.set("page", String(page))
    const qs = next.toString()
    return `${base}/leads${qs ? `?${qs}` : ""}`
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Leads"
        description={`${total.toLocaleString("pt-BR")} lead${total === 1 ? "" : "s"} ${filters.q || filters.stage || filters.owner || filters.website || filters.minScore !== undefined ? "encontrados com os filtros" : "na organização"}.`}
        actions={
          <>
            {canProspect ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/prospecting`}>
                  <Radar aria-hidden /> Prospectar
                </Link>
              </Button>
            ) : null}
            {canWrite ? <CreateLeadDialog orgId={ctx.org.id} slug={ctx.org.slug} /> : null}
          </>
        }
      />

      <LeadFilters
        stages={stages.map((s) => ({ value: s.id, label: s.name }))}
        members={members.map((m) => ({ value: m.userId, label: m.name }))}
        canSeeOwners
      />

      <SelectionProvider ids={canDelete ? items.map((l) => l.id) : []}>
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={total === 0 && !filters.q ? "Nenhum lead ainda" : "Nenhum lead encontrado"}
            description={
              canProspect
                ? "Prospecte empresas por nicho e região ou cadastre um lead manualmente."
                : "Ajuste os filtros ou aguarde a equipe comercial cadastrar leads."
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {canDelete ? (
                  <TableHead className="w-10 pr-0">
                    <SelectAllCheckbox label="Selecionar todos os leads desta página" />
                  </TableHead>
                ) : null}
                <TableHead>Empresa</TableHead>
                <TableHead className="hidden md:table-cell">Estágio</TableHead>
                <TableHead>Score</TableHead>
                <TableHead className="hidden lg:table-cell">Responsável</TableHead>
                <TableHead className="hidden sm:table-cell">Website</TableHead>
                {canDelete ? (
                  <TableHead className="w-12">
                    <span className="sr-only">Ações</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((lead) => {
                const stage = lead.stageId ? stageById.get(lead.stageId) : undefined
                const owner = lead.ownerId ? memberById.get(lead.ownerId) : undefined
                const place = [lead.niche, [lead.city, lead.state].filter(Boolean).join(" - ")].filter(Boolean).join(" · ")
                return (
                  <TableRow key={lead.id} className="relative">
                    {canDelete ? (
                      <TableCell className="w-10 pr-0">
                        <RowCheckbox id={lead.id} label={`Selecionar ${lead.name}`} />
                      </TableCell>
                    ) : null}
                    <TableCell className="max-w-0 min-w-48">
                      <Link
                        href={`${base}/leads/${lead.id}`}
                        className="block truncate font-medium after:absolute after:inset-0 hover:underline focus-visible:outline-none"
                      >
                        {lead.name}
                      </Link>
                      {place ? <p className="truncate text-xs text-muted-foreground">{place}</p> : null}
                      {lead.tags.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {lead.tags.slice(0, 3).map((t) => (
                            <ColorBadge key={t.id} color={t.color}>
                              {t.name}
                            </ColorBadge>
                          ))}
                          {lead.tags.length > 3 ? <Badge>+{lead.tags.length - 3}</Badge> : null}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {stage ? <ColorBadge color={stage.color}>{stage.name}</ColorBadge> : "—"}
                    </TableCell>
                    <TableCell>
                      <ScoreBadge score={lead.score} />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {owner ? (
                        <span className="flex items-center gap-2 text-sm">
                          <Avatar name={owner.name} className="size-6" />
                          <span className="truncate">{owner.name}</span>
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {lead.hasWebsite ? (
                        <Badge>
                          <Globe aria-hidden /> Possui
                        </Badge>
                      ) : (
                        <Badge tone="primary">Sem website</Badge>
                      )}
                    </TableCell>
                    {canDelete ? (
                      <TableCell className="w-12 text-right">
                        <DeleteLeadButton
                          compact
                          orgId={ctx.org.id}
                          leadId={lead.id}
                          slug={ctx.org.slug}
                          name={lead.name}
                          sites={sitesByLead.get(lead.id) ?? 0}
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      {canDelete ? <LeadBulkActions orgId={ctx.org.id} sitesByLead={Object.fromEntries(sitesByLead)} /> : null}
      </SelectionProvider>

      {pages > 1 ? (
        <nav aria-label="Paginação" className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">
            Página {filters.page} de {pages}
          </span>
          <div className="flex gap-2">
            {filters.page > 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={pageHref(filters.page - 1)} rel="prev">
                  <ChevronLeft aria-hidden /> Anterior
                </Link>
              </Button>
            ) : null}
            {filters.page < pages ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={pageHref(filters.page + 1)} rel="next">
                  Próxima <ChevronRight aria-hidden />
                </Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  )
}
