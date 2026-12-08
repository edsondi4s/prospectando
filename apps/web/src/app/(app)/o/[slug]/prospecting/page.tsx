import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import type { Metadata } from "next"
import { ProspectingClient } from "@/components/prospecting/prospecting-client"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Prospecção" }
/** A busca (Server Action desta página) pode fazer duas rodadas pelas instâncias públicas do Overpass. */
export const maxDuration = 120

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

function describeParams(params: unknown): string {
  if (typeof params !== "object" || params === null) return "—"
  const p = params as Record<string, unknown>
  const keyword = typeof p.keyword === "string" ? p.keyword : ""
  const region = typeof p.region === "string" && p.region ? ` em ${p.region}` : ""
  return `${keyword}${region}` || "—"
}

const STATUS = {
  completed: { tone: "success", label: "Concluída" },
  failed: { tone: "danger", label: "Falhou" },
  pending: { tone: "neutral", label: "Em andamento" },
} as const

export default async function ProspectingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "prospecting.run")
  const supabase = await createClient()

  const [quota, history] = await Promise.all([
    supabase.rpc("prospecting_quota", { p_org: ctx.org.id }),
    supabase
      .from("prospecting_searches")
      .select("id, params, status, results_count, imported_count, created_at, user:profiles(full_name, email)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(10),
  ])
  const q = quota.data?.[0]

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Prospecção"
        description="Encontre empresas por nicho e região com dados abertos do OpenStreetMap, avalie a oportunidade e importe como leads."
      />

      {q ? (
        <ProspectingClient orgId={ctx.org.id} slug={ctx.org.slug} initialQuota={{ used: q.used, limit: q.monthly_limit }} />
      ) : (
        <Alert tone="danger">Não foi possível carregar a quota de prospecção.</Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Buscas recentes</CardTitle>
          <CardDescription>Histórico de requisições da organização (os resultados não são armazenados).</CardDescription>
        </CardHeader>
        <CardContent className="p-0 pt-4">
          {(history.data ?? []).length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted-foreground">Nenhuma busca realizada.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Busca</TableHead>
                  <TableHead className="hidden sm:table-cell">Por</TableHead>
                  <TableHead>Resultado</TableHead>
                  <TableHead className="hidden md:table-cell">Quando</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(history.data ?? []).map((s) => {
                  const status = STATUS[s.status]
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="max-w-0 min-w-40 truncate">{describeParams(s.params)}</TableCell>
                      <TableCell className="hidden sm:table-cell">{s.user?.full_name || s.user?.email || "—"}</TableCell>
                      <TableCell>
                        {s.status === "completed" ? (
                          <span className="text-sm tabular-nums">
                            {s.results_count ?? 0} encontrados · {s.imported_count} importados
                          </span>
                        ) : (
                          <Badge tone={status.tone}>{status.label}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{dateTime.format(new Date(s.created_at))}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
