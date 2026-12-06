import { STEP_LABELS, type GenerationStep } from "@leadstudio/ai/steps"
import { can } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { ChevronLeft, ChevronRight, LayoutTemplate, SearchX, Sparkles } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { RowCheckbox, SelectAllCheckbox, SelectionProvider } from "@/components/bulk-selection"
import { PrototypeBulkActions } from "@/components/prototypes/delete-prototypes"
import { PrototypeFilters } from "@/components/prototypes/prototype-filters"
import { formatUsd, STATUS_LABELS, STATUS_TONES } from "@/components/generation/job-view"
import { requireOrg } from "@/lib/auth"
import { applyPrototypeFilters, enrichPrototypes, filterOptions, hasPrototypeFilters, prototypeListParamsSchema } from "@/lib/prototype-list"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Protótipos" }

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Teto de protótipos carregados para busca e filtros (a página mostra 50 por vez). */
const MAX_PROTOTYPES = 1000

export default async function PrototypesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  const raw = await searchParams
  const filters = prototypeListParamsSchema.parse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])))
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`

  const [prototypes, generated, jobs] = await Promise.all([
    supabase
      .from("prototypes")
      .select("id, name, status, created_at, lead_id, lead:leads(name, niche, category, city, state), pages:prototype_pages(count)")
      .eq("organization_id", ctx.org.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(MAX_PROTOTYPES),
    // Protótipos que saíram de uma geração com IA (os demais vieram do modelo pronto).
    supabase.from("generation_jobs").select("prototype_id").eq("organization_id", ctx.org.id).eq("status", "succeeded").not("prototype_id", "is", null),
    supabase
      .from("generation_jobs")
      .select("id, status, current_step, cost_micros, error_message, created_at, lead_id, prototype_id, lead:leads(name)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ])

  const all = enrichPrototypes(prototypes.data ?? [], new Set((generated.data ?? []).flatMap((j) => (j.prototype_id ? [j.prototype_id] : []))))
  const options = filterOptions(all)
  const { items, total, page, pages } = applyPrototypeFilters(all, filters)
  const filtering = hasPrototypeFilters(filters)
  const canDelete = can(ctx.role, "prototypes.delete")
  const recent = jobs.data ?? []

  const pageHref = (n: number) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string" && k !== "page") next.set(k, v)
    if (n > 1) next.set("page", String(n))
    const qs = next.toString()
    return `${base}/prototypes${qs ? `?${qs}` : ""}`
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Protótipos"
        description={
          all.length === 0
            ? "Sites gerados com IA a partir dos leads. Gere um novo protótipo na página de um lead."
            : filtering
              ? `${total.toLocaleString("pt-BR")} de ${all.length.toLocaleString("pt-BR")} protótipo${all.length === 1 ? "" : "s"} com os filtros.`
              : `${all.length.toLocaleString("pt-BR")} protótipo${all.length === 1 ? "" : "s"}. Gere um novo na página de um lead.`
        }
      />

      {all.length === 0 ? (
        <EmptyState
          icon={<LayoutTemplate />}
          title="Nenhum protótipo ainda"
          description="Abra um lead e use “Gerar site” para criar o primeiro protótipo."
        />
      ) : (
        <>
          <PrototypeFilters niches={options.niches} places={options.places} />
          {items.length === 0 ? (
            <EmptyState icon={<SearchX />} title="Nenhum protótipo encontrado" description="Tente outro termo de busca ou limpe os filtros." />
          ) : (
            <SelectionProvider ids={canDelete ? items.map((p) => p.id) : []}>
              <Card className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {canDelete ? (
                        <TableHead className="w-10 pr-0">
                          <SelectAllCheckbox label="Selecionar todos os protótipos" />
                        </TableHead>
                      ) : null}
                      <TableHead>Protótipo</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Nicho</TableHead>
                      <TableHead>Cidade</TableHead>
                      <TableHead>Origem</TableHead>
                      <TableHead>Páginas</TableHead>
                      <TableHead>Criado em</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((p) => (
                      <TableRow key={p.id}>
                        {canDelete ? (
                          <TableCell className="w-10 pr-0">
                            <RowCheckbox id={p.id} label={`Selecionar ${p.name}`} />
                          </TableCell>
                        ) : null}
                        <TableCell className="font-medium">
                          <Link href={`${base}/prototypes/${p.id}`} className="hover:underline">
                            {p.name}
                          </Link>
                          {p.status !== "draft" ? (
                            <Badge tone={p.status === "published" ? "success" : "neutral"} className="ml-2">
                              {p.status === "published" ? "Publicado" : p.status === "archived" ? "Arquivado" : "Gerando"}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {p.lead_id && p.lead ? (
                            <Link href={`${base}/leads/${p.lead_id}`} className="text-muted-foreground hover:underline">
                              {p.lead.name}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">Lead removido</span>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{p.niche ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{p.place ?? "—"}</TableCell>
                        <TableCell>
                          {p.origin === "ai" ? (
                            <Badge tone="violet">
                              <Sparkles aria-hidden /> IA
                            </Badge>
                          ) : (
                            <Badge tone="neutral">
                              <LayoutTemplate aria-hidden /> Modelo pronto
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums">{p.pages[0]?.count ?? 0}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{dateTime.format(new Date(p.created_at))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
              {canDelete ? <PrototypeBulkActions orgId={ctx.org.id} /> : null}
            </SelectionProvider>
          )}
          {pages > 1 ? (
            <nav aria-label="Paginação" className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">
                Página {page} de {pages}
              </p>
              <div className="flex gap-2">
                {page > 1 ? (
                  <Button asChild variant="secondary" size="sm">
                    <Link href={pageHref(page - 1)}>
                      <ChevronLeft aria-hidden /> Anterior
                    </Link>
                  </Button>
                ) : null}
                {page < pages ? (
                  <Button asChild variant="secondary" size="sm">
                    <Link href={pageHref(page + 1)}>
                      Próxima <ChevronRight aria-hidden />
                    </Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}

      <section aria-labelledby="recent-generations" className="grid gap-3">
        <h2 id="recent-generations" className="text-base font-semibold">
          Gerações recentes
        </h2>
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma geração solicitada.</p>
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Etapa</TableHead>
                  <TableHead>Custo IA</TableHead>
                  <TableHead>Solicitada em</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell>
                      <Link href={`${base}/leads/${j.lead_id}`} className="hover:underline">
                        {j.lead?.name ?? "Lead"}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge tone={STATUS_TONES[j.status]}>{STATUS_LABELS[j.status]}</Badge>
                      {j.status === "failed" && j.error_message ? <p className="mt-1 text-xs text-muted-foreground">{j.error_message}</p> : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {j.current_step ? (STEP_LABELS[j.current_step as GenerationStep] ?? j.current_step) : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums">{formatUsd(Number(j.cost_micros))}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{dateTime.format(new Date(j.created_at))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>
    </div>
  )
}
