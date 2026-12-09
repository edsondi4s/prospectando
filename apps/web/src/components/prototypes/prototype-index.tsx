import { nodeTreeSchema, themeSchema, type SiteNode, type Theme } from "@leadstudio/site-schema"
import { can } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card } from "@leadstudio/ui/card"
import { cn } from "@leadstudio/ui/cn"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { BadgeCheck, BarChart3, ChevronLeft, ChevronRight, ExternalLink, Globe, LayoutGrid, LayoutTemplate, List, SearchX, Sparkles } from "lucide-react"
import Link from "next/link"
import type * as React from "react"
import { z } from "zod"
import { RowCheckbox, SelectAllCheckbox, SelectionProvider } from "@/components/bulk-selection"
import { PrototypeBulkActions } from "@/components/prototypes/delete-prototypes"
import { PrototypeFilters } from "@/components/prototypes/prototype-filters"
import { SiteThumb } from "@/components/prototypes/site-thumb"
import type { OrgContext } from "@/lib/auth"
import {
  applyPrototypeFilters,
  enrichPrototypes,
  filterOptions,
  hasPrototypeFilters,
  LIVE_SUBSCRIPTION_STATUSES,
  type LiveSubscriptionStatus,
  prototypeListParamsSchema,
  type PrototypeListItem,
} from "@/lib/prototype-list"
import { publicSiteUrl } from "@/lib/site-host"
import { createClient } from "@/lib/supabase/server"

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Teto de protótipos carregados para busca e filtros (a página mostra 50 por vez). */
const MAX_PROTOTYPES = 1000
/** Seções da página inicial desenhadas na miniatura (o resto fica fora do quadro). */
const THUMB_SECTIONS = 2

export type PrototypeScope = "drafts" | "published"

const COPY = {
  drafts: {
    title: "Protótipos",
    path: "prototypes",
    noun: ["protótipo", "protótipos"],
    intro: "Gere um novo na página de um lead.",
    emptyTitle: "Nenhum protótipo em andamento",
    emptyText: "Abra um lead e use “Gerar site” para criar um protótipo. Os publicados ficam em Sites publicados.",
  },
  published: {
    title: "Sites publicados",
    path: "sites",
    noun: ["site publicado", "sites publicados"],
    intro: "Ao despublicar, o site volta para Protótipos.",
    emptyTitle: "Nenhum site publicado",
    emptyText: "Publique um protótipo pela página dele e ele aparece aqui.",
  },
} as const

interface Thumb {
  theme: Theme
  header: SiteNode | null
  root: SiteNode
}

function tree(value: unknown, root: SiteNode["type"]): SiteNode | null {
  const parsed = nodeTreeSchema(root).safeParse(value)
  return parsed.success ? parsed.data : null
}

/** Tema, cabeçalho e o começo da página inicial de cada protótipo da página atual. */
async function loadThumbs(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, ids: string[]): Promise<Map<string, Thumb>> {
  const out = new Map<string, Thumb>()
  if (ids.length === 0) return out
  const [protos, pages] = await Promise.all([
    supabase.from("prototypes").select("id, theme, globals").eq("organization_id", orgId).in("id", ids),
    supabase.from("prototype_pages").select("prototype_id, content").eq("organization_id", orgId).eq("path", "/").in("prototype_id", ids),
  ])
  const home = new Map((pages.data ?? []).map((p) => [p.prototype_id, p.content]))
  for (const p of protos.data ?? []) {
    const theme = themeSchema.safeParse(p.theme)
    const root = tree(home.get(p.id), "page")
    if (!theme.success || !root) continue
    const globals = z.object({ header: z.unknown() }).safeParse(p.globals)
    // Só o topo da página vai para o navegador: a miniatura não mostra o resto.
    out.set(p.id, {
      theme: theme.data,
      header: globals.success ? tree(globals.data.header, "header") : null,
      root: { ...root, children: (root.children ?? []).slice(0, THUMB_SECTIONS) },
    })
  }
  return out
}

/** Endereço público de cada site publicado (domínio próprio ativo ou subdomínio). */
async function loadUrls(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, items: PrototypeListItem[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (items.length === 0) return out
  const { data } = await supabase
    .from("prototype_domains")
    .select("prototype_id, hostname, verified_at")
    .eq("organization_id", orgId)
    .eq("status", "active")
    .in(
      "prototype_id",
      items.map((i) => i.id),
    )
    .order("verified_at")
  const hosts = new Map<string, string>()
  for (const d of data ?? []) if (!hosts.has(d.prototype_id)) hosts.set(d.prototype_id, d.hostname)
  for (const item of items) {
    const url = publicSiteUrl({ slug: item.site_slug ?? null, primaryHost: hosts.get(item.id) ?? null })
    if (url) out.set(item.id, url)
  }
  return out
}

function OriginBadge({ origin }: { origin: PrototypeListItem["origin"] }) {
  return origin === "ai" ? (
    <Badge tone="violet">
      <Sparkles aria-hidden /> IA
    </Badge>
  ) : (
    <Badge tone="neutral">
      <LayoutTemplate aria-hidden /> Modelo pronto
    </Badge>
  )
}

const SUBSCRIPTION_BADGE: Record<LiveSubscriptionStatus, { label: string; tone: "success" | "warning" }> = {
  active: { label: "Assinatura ativa", tone: "success" },
  trialing: { label: "Assinatura em teste", tone: "success" },
  past_due: { label: "Pagamento atrasado", tone: "warning" },
}

/** Ordem de prioridade quando um protótipo tem mais de uma assinatura viva. */
const SUBSCRIPTION_RANK: Record<LiveSubscriptionStatus, number> = { active: 3, trialing: 2, past_due: 1 }

function SubscriptionBadge({ status }: { status: LiveSubscriptionStatus | null | undefined }) {
  if (!status) return null
  const { label, tone } = SUBSCRIPTION_BADGE[status]
  return (
    <Badge tone={tone}>
      <BadgeCheck aria-hidden /> {label}
    </Badge>
  )
}

function ViewToggle({ view, href }: { view: "list" | "grid"; href: (view: "list" | "grid") => string }) {
  const option = (value: "list" | "grid", label: string, icon: React.ReactNode) => (
    <Link
      href={href(value)}
      scroll={false}
      aria-current={view === value ? "true" : undefined}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-4",
        view === value && "bg-surface text-foreground shadow-[inset_0_0_0_1px_var(--border)]",
      )}
    >
      {icon}
    </Link>
  )
  return (
    <div role="group" aria-label="Visualização" className="flex shrink-0 gap-0.5 rounded-lg bg-surface-2 p-0.5">
      {option("list", "Ver em lista", <List />)}
      {option("grid", "Ver em miniaturas", <LayoutGrid />)}
    </div>
  )
}

/**
 * Listagem de protótipos em andamento ou de sites publicados (mesma busca,
 * filtros e seleção em massa), em lista ou em miniaturas.
 */
export async function PrototypeIndex({
  ctx,
  scope,
  searchParams,
  after,
}: {
  ctx: OrgContext
  scope: PrototypeScope
  searchParams: Record<string, string | string[] | undefined>
  after?: React.ReactNode
}) {
  const copy = COPY[scope]
  const filters = prototypeListParamsSchema.parse(Object.fromEntries(Object.entries(searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])))
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`
  const listPath = `${base}/${copy.path}`

  let query = supabase
    .from("prototypes")
    .select("id, name, status, created_at, published_at, site_slug, lead_id, lead:leads(name, niche, category, city, state), pages:prototype_pages(count)")
    .eq("organization_id", ctx.org.id)
    .is("deleted_at", null)
  query = scope === "published" ? query.not("published_version_id", "is", null) : query.is("published_version_id", null)

  const showSubscriptions = can(ctx.role, "billing.read")
  const [prototypes, generated, subscriptions] = await Promise.all([
    query.order("created_at", { ascending: false }).limit(MAX_PROTOTYPES),
    // Protótipos que saíram de uma geração com IA (os demais vieram do modelo pronto).
    supabase.from("generation_jobs").select("prototype_id").eq("organization_id", ctx.org.id).eq("status", "succeeded").not("prototype_id", "is", null),
    // Assinaturas vivas (só para quem vê o financeiro).
    showSubscriptions
      ? supabase.from("subscriptions").select("prototype_id, status").eq("organization_id", ctx.org.id).in("status", [...LIVE_SUBSCRIPTION_STATUSES]).limit(5000)
      : Promise.resolve({ data: [] as { prototype_id: string; status: string }[] }),
  ])

  const subByPrototype = new Map<string, LiveSubscriptionStatus>()
  for (const s of subscriptions.data ?? []) {
    const status = s.status as LiveSubscriptionStatus
    const current = subByPrototype.get(s.prototype_id)
    if (!current || SUBSCRIPTION_RANK[status] > SUBSCRIPTION_RANK[current]) subByPrototype.set(s.prototype_id, status)
  }
  const all = enrichPrototypes(prototypes.data ?? [], new Set((generated.data ?? []).flatMap((j) => (j.prototype_id ? [j.prototype_id] : [])))).map(
    (p) => ({ ...p, subscription: subByPrototype.get(p.id) ?? null }),
  )
  const subscribedCount = all.filter((p) => p.subscription).length
  const options = filterOptions(all)
  const { items, total, page, pages } = applyPrototypeFilters(all, filters)
  const filtering = hasPrototypeFilters(filters)
  const canDelete = can(ctx.role, "prototypes.delete")
  const grid = filters.view === "grid"

  const [thumbs, urls] = await Promise.all([
    grid ? loadThumbs(supabase, ctx.org.id, items.map((i) => i.id)) : Promise.resolve(new Map<string, Thumb>()),
    scope === "published" ? loadUrls(supabase, ctx.org.id, items) : Promise.resolve(new Map<string, string>()),
  ])

  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries(searchParams)) if (typeof v === "string") next.set(k, v)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    const qs = next.toString()
    return `${listPath}${qs ? `?${qs}` : ""}`
  }
  const pageHref = (n: number) => hrefWith({ page: n > 1 ? String(n) : null })
  const viewHref = (v: "list" | "grid") => hrefWith({ view: v === "list" ? null : v, page: null })

  const noun = (n: number) => (n === 1 ? copy.noun[0] : copy.noun[1])
  const description =
    all.length === 0
      ? copy.intro
      : filtering
        ? `${total.toLocaleString("pt-BR")} de ${all.length.toLocaleString("pt-BR")} ${noun(all.length)} com os filtros.`
        : `${all.length.toLocaleString("pt-BR")} ${noun(all.length)}${showSubscriptions && subscribedCount > 0 ? `, ${subscribedCount.toLocaleString("pt-BR")} com assinatura ativa` : ""}. ${copy.intro}`

  const statusBadge = (p: PrototypeListItem) =>
    scope === "drafts" && p.status !== "draft" ? (
      <Badge tone="neutral">{p.status === "archived" ? "Arquivado" : p.status === "generating" ? "Gerando" : p.status}</Badge>
    ) : null

  const client = (p: PrototypeListItem) =>
    p.lead_id && p.lead ? (
      <Link href={`${base}/leads/${p.lead_id}`} className="relative z-10 text-muted-foreground hover:underline">
        {p.lead.name}
      </Link>
    ) : (
      <span className="text-muted-foreground">Lead removido</span>
    )

  const when = (p: PrototypeListItem) => dateTime.format(new Date(scope === "published" && p.published_at ? p.published_at : p.created_at))

  const siteLinks = (p: PrototypeListItem) => {
    const url = urls.get(p.id)
    return (
      <span className="relative z-10 inline-flex items-center gap-3">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary-text hover:underline">
            <ExternalLink aria-hidden className="size-3.5" /> {url.replace(/^https?:\/\//, "")}
          </a>
        ) : null}
        <Link href={`${base}/prototypes/${p.id}/insights`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <BarChart3 aria-hidden className="size-3.5" /> Métricas
        </Link>
      </span>
    )
  }

  return (
    <div className="grid gap-6">
      <PageHeader title={copy.title} description={description} />

      {all.length === 0 ? (
        <EmptyState icon={scope === "published" ? <Globe /> : <LayoutTemplate />} title={copy.emptyTitle} description={copy.emptyText} />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <PrototypeFilters niches={options.niches} places={options.places} subscribed={showSubscriptions ? subscribedCount : undefined} />
            </div>
            <ViewToggle view={filters.view} href={viewHref} />
          </div>
          {items.length === 0 ? (
            <EmptyState icon={<SearchX />} title={`Nenhum ${copy.noun[0]} encontrado`} description="Tente outro termo de busca ou limpe os filtros." />
          ) : (
            <SelectionProvider ids={canDelete ? items.map((p) => p.id) : []}>
              {grid ? (
                <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((p) => {
                    const thumb = thumbs.get(p.id)
                    return (
                      <li
                        key={p.id}
                        className={cn(
                          "group relative overflow-hidden rounded-xl border border-border bg-surface shadow-xs transition-shadow hover:shadow-md",
                          p.subscription === "active" || p.subscription === "trialing" ? "border-success/50 ring-1 ring-success/30" : null,
                        )}
                      >
                        <div className="border-b border-border">
                          {thumb ? (
                            <SiteThumb theme={thumb.theme} header={thumb.header} root={thumb.root} />
                          ) : (
                            <div className="flex aspect-[16/10] items-center justify-center bg-surface-2 text-muted-foreground">
                              <LayoutTemplate aria-hidden className="size-8" />
                            </div>
                          )}
                        </div>
                        {canDelete ? (
                          <div className="absolute top-2 left-2 z-10 rounded-md bg-surface/90 p-1.5 shadow-sm backdrop-blur">
                            <RowCheckbox id={p.id} label={`Selecionar ${p.name}`} />
                          </div>
                        ) : null}
                        <div className="grid gap-1.5 p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <Link href={`${base}/prototypes/${p.id}`} className="min-w-0 font-medium after:absolute after:inset-0 hover:underline">
                              <span className="line-clamp-1">{p.name}</span>
                            </Link>
                            <OriginBadge origin={p.origin} />
                          </div>
                          <p className="line-clamp-1 text-sm">{client(p)}</p>
                          <p className="line-clamp-1 text-xs text-muted-foreground">
                            {[p.niche, p.place].filter(Boolean).join(" · ") || "Sem nicho"} · {when(p)}
                          </p>
                          {statusBadge(p) || p.subscription ? (
                            <div className="flex flex-wrap gap-1.5">
                              {statusBadge(p)}
                              <SubscriptionBadge status={p.subscription} />
                            </div>
                          ) : null}
                          {scope === "published" ? <p className="truncate text-xs">{siteLinks(p)}</p> : null}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <Card className="overflow-x-auto p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {canDelete ? (
                          <TableHead className="w-10 pr-0">
                            <SelectAllCheckbox label={`Selecionar todos os ${copy.noun[1]}`} />
                          </TableHead>
                        ) : null}
                        <TableHead>{scope === "published" ? "Site" : "Protótipo"}</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Nicho</TableHead>
                        <TableHead>Cidade</TableHead>
                        <TableHead>Origem</TableHead>
                        <TableHead>Páginas</TableHead>
                        <TableHead>{scope === "published" ? "Publicado em" : "Criado em"}</TableHead>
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
                            {statusBadge(p) ? <span className="ml-2">{statusBadge(p)}</span> : null}
                            {p.subscription ? (
                              <span className="ml-2">
                                <SubscriptionBadge status={p.subscription} />
                              </span>
                            ) : null}
                            {scope === "published" ? <div className="mt-0.5 text-xs font-normal">{siteLinks(p)}</div> : null}
                          </TableCell>
                          <TableCell>{client(p)}</TableCell>
                          <TableCell className="text-muted-foreground">{p.niche ?? "—"}</TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">{p.place ?? "—"}</TableCell>
                          <TableCell>
                            <OriginBadge origin={p.origin} />
                          </TableCell>
                          <TableCell className="tabular-nums">{p.pages[0]?.count ?? 0}</TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{when(p)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              )}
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

      {after}
    </div>
  )
}
