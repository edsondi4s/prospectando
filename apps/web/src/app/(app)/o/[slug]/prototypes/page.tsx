import { STEP_LABELS, type GenerationStep } from "@leadstudio/ai/steps"
import { Badge } from "@leadstudio/ui/badge"
import { Card } from "@leadstudio/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import type { Metadata } from "next"
import Link from "next/link"
import { formatUsd, STATUS_LABELS, STATUS_TONES } from "@/components/generation/job-view"
import { PrototypeIndex } from "@/components/prototypes/prototype-index"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Protótipos" }

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Protótipos ainda não publicados (os publicados ficam em Sites publicados). */
export default async function PrototypesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "leads.read")
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`
  const jobs = await supabase
    .from("generation_jobs")
    .select("id, status, current_step, cost_micros, error_message, created_at, lead_id, prototype_id, lead:leads(name)")
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .limit(20)
  const recent = jobs.data ?? []

  return (
    <PrototypeIndex
      ctx={ctx}
      scope="drafts"
      searchParams={await searchParams}
      after={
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
      }
    />
  )
}
