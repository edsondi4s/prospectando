import { Button } from "@leadstudio/ui/button"
import { Card } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { ScrollText } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { AUDIT_ACTION_LABELS } from "@/lib/audit"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Auditoria" }

const PAGE_SIZE = 50
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" })

function summarize(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return ""
  return Object.entries(metadata as Record<string, unknown>)
    .map(([k, v]) => {
      if (v && typeof v === "object" && "from" in v && "to" in v) {
        const change = v as { from: unknown; to: unknown }
        return `${k}: ${String(change.from)} → ${String(change.to)}`
      }
      return `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`
    })
    .join(" · ")
}

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "audit.read")
  const page = Math.max(1, Math.min(1000, Number.parseInt((await searchParams).page ?? "1", 10) || 1))
  const from = (page - 1) * PAGE_SIZE
  const supabase = await createClient()
  const { data, count, error } = await supabase
    .from("audit_logs")
    .select("id, action, entity_type, entity_id, metadata, ip, created_at, actor:profiles!audit_logs_actor_id_profiles_fkey(full_name, email)", {
      count: "exact",
    })
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1)
  if (error) throw new Error("Falha ao carregar auditoria")
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE))

  return (
    <div className="grid gap-8 [&>*]:min-w-0">
      <PageHeader title="Auditoria" description="Registro imutável das ações administrativas da organização." />
      <Card>
        {data && data.length > 0 ? (
          <>
          <ul className="divide-y divide-border md:hidden" aria-label="Eventos de auditoria">
            {data.map((row) => {
              const details = summarize(row.metadata)
              return (
                <li key={row.id} className="grid gap-1 p-4">
                  <div className="font-medium">{AUDIT_ACTION_LABELS[row.action] ?? row.action}</div>
                  <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">{dateTime.format(new Date(row.created_at))}</span>
                    <span aria-hidden>·</span>
                    <span className="min-w-0 truncate">{row.actor?.full_name || row.actor?.email || "Sistema"}</span>
                  </div>
                  {details ? <p className="text-xs break-words text-muted-foreground">{details}</p> : null}
                </li>
              )
            })}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Quem</TableHead>
                <TableHead>Ação</TableHead>
                <TableHead className="hidden md:table-cell">Detalhes</TableHead>
                <TableHead className="hidden lg:table-cell">IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{dateTime.format(new Date(row.created_at))}</TableCell>
                  <TableCell className="max-w-48 truncate">{row.actor?.full_name || row.actor?.email || "Sistema"}</TableCell>
                  <TableCell className="whitespace-nowrap font-medium">{AUDIT_ACTION_LABELS[row.action] ?? row.action}</TableCell>
                  <TableCell className="hidden max-w-80 truncate text-xs text-muted-foreground md:table-cell">{summarize(row.metadata)}</TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground lg:table-cell">{row.ip ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        ) : (
          <EmptyState icon={<ScrollText />} title="Nenhum evento registrado" />
        )}
      </Card>
      {totalPages > 1 ? (
        <nav aria-label="Paginação" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>
            Página {page} de {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`?page=${page - 1}`}>Anterior</Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`?page=${page + 1}`}>Próxima</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  )
}
