import { STEP_LABELS, type GenerationStep } from "@leadstudio/ai/steps"
import { can } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Card } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { LayoutTemplate } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { RowCheckbox, SelectAllCheckbox, SelectionProvider } from "@/components/bulk-selection"
import { PrototypeBulkActions } from "@/components/prototypes/delete-prototypes"
import { formatUsd, STATUS_LABELS, STATUS_TONES } from "@/components/generation/job-view"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Protótipos" }

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

export default async function PrototypesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`

  const [prototypes, jobs] = await Promise.all([
    supabase
      .from("prototypes")
      .select("id, name, status, created_at, lead_id, lead:leads(name), pages:prototype_pages(count)")
      .eq("organization_id", ctx.org.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("generation_jobs")
      .select("id, status, current_step, cost_micros, error_message, created_at, lead_id, prototype_id, lead:leads(name)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ])

  const items = prototypes.data ?? []
  const canDelete = can(ctx.role, "prototypes.delete")
  const recent = jobs.data ?? []

  return (
    <div className="grid gap-6">
      <PageHeader title="Protótipos" description="Sites gerados com IA a partir dos leads. Gere um novo protótipo na página de um lead." />

      {items.length === 0 ? (
        <EmptyState
          icon={<LayoutTemplate />}
          title="Nenhum protótipo ainda"
          description="Abra um lead e use “Gerar site” para criar o primeiro protótipo."
        />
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
                <TableHead>Lead</TableHead>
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
                  <TableCell className="tabular-nums">{p.pages[0]?.count ?? 0}</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{dateTime.format(new Date(p.created_at))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        {canDelete ? <PrototypeBulkActions orgId={ctx.org.id} /> : null}
        </SelectionProvider>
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
