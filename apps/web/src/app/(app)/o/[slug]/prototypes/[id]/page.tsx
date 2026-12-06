import { guidelinesForSegment, jobGuidelinesSchema, type JobGuideline } from "@leadstudio/ai/guidelines"
import { nodeTreeSchema, themeSchema, type SiteNode } from "@leadstudio/site-schema"
import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { buttonVariants } from "@leadstudio/ui/button"
import { ArrowLeft, PencilRuler } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { formatUsd } from "@/components/generation/job-view"
import { PublishCard } from "@/components/prototypes/publish-card"
import { ShareCard } from "@/components/prototypes/share-card"
import { fontLabel, SitePreview } from "@/components/prototypes/site-preview"
import { requireOrg } from "@/lib/auth"
import { publicEnv, serverEnv } from "@/lib/env"
import { decryptShareToken, shareKey } from "@/lib/share-token"
import { publicSiteUrl } from "@/lib/site-host"
import { suggestSiteSlug } from "@/lib/site-slug"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"
import { DeletePrototypeButton } from "@/components/prototypes/delete-prototypes"

export const metadata: Metadata = { title: "Protótipo" }

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" })
/** Diretrizes copiadas no job que valiam para o segmento identificado (só geração por IA). */
function guidelinesUsed(job: { engine: string; guidelines: unknown; steps: unknown } | null): JobGuideline[] | null {
  if (!job || job.engine !== "ai") return null
  const list = jobGuidelinesSchema.safeParse(job.guidelines)
  if (!list.success) return null
  const segment = z.object({ segment: z.object({ output: z.object({ segment: z.string() }) }) }).safeParse(job.steps)
  return guidelinesForSegment(list.data, segment.success ? segment.data.segment.output.segment : undefined)
}

const LAYOUT_LABELS = {
  hero: { split: "abertura com imagem ao lado", "split-reverse": "abertura com imagem à esquerda", centered: "abertura centralizada", banner: "abertura em faixa", immersive: "abertura imersiva com foto ou vídeo" },
  features: { cards: "serviços em cards", list: "serviços em lista", rows: "serviços em linhas" },
  header: { light: "cabeçalho claro", dark: "cabeçalho escuro", brand: "cabeçalho na cor da marca" },
} as const

function layoutSummary(layout: { hero: keyof typeof LAYOUT_LABELS.hero; features: keyof typeof LAYOUT_LABELS.features; header: keyof typeof LAYOUT_LABELS.header }): string {
  return [LAYOUT_LABELS.hero[layout.hero], LAYOUT_LABELS.features[layout.features], LAYOUT_LABELS.header[layout.header]].join(", ")
}

const REASONS: Record<string, string> = {
  generation: "Gerada por IA",
  template: "Criada a partir de modelo pronto",
  manual: "Salva manualmente",
  autosave: "Salvamento automático",
  publish: "Publicação",
  restore: "Restauração",
}

/** Data já passou (fora do corpo do componente: leitura do relógio no servidor). */
function isPast(iso: string | null): boolean {
  return iso !== null && new Date(iso).getTime() <= Date.now()
}

const seoSchema = z.object({ title: z.string(), description: z.string() }).partial()

function tree(value: unknown, root: SiteNode["type"]): SiteNode | null {
  const parsed = nodeTreeSchema(root).safeParse(value)
  return parsed.success ? parsed.data : null
}

export default async function PrototypePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug, id } = await params
  const { page: pagePath } = await searchParams
  const ctx = await requireOrg(slug, "leads.read")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`

  const { data: proto } = await supabase
    .from("prototypes")
    .select("id, name, status, theme, globals, created_at, updated_at, lead_id, current_version_id, site_slug, published_version_id, published_at, lead:leads(name)")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) notFound()

  const [pages, versions, job, shareLinks, domains] = await Promise.all([
    supabase.from("prototype_pages").select("id, path, title, position, content, seo").eq("prototype_id", id).order("position"),
    supabase.from("prototype_versions").select("id, number, reason, created_at").eq("prototype_id", id).order("number", { ascending: false }),
    supabase.from("generation_jobs").select("cost_micros, steps, finished_at, engine, guidelines").eq("prototype_id", id).maybeSingle(),
    supabase
      .from("prototype_share_links")
      .select("id, created_at, expires_at, revoked_at, view_count, last_viewed_at, token_ciphertext")
      .eq("organization_id", ctx.org.id)
      .eq("prototype_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("prototype_domains")
      .select("id, hostname, status, verification_token, last_error, last_checked_at, verified_at")
      .eq("organization_id", ctx.org.id)
      .eq("prototype_id", id)
      .order("created_at"),
  ])

  const canShareLinks = can(ctx.role, "generation.request")
  const linkKey = shareKey(serverEnv().SHARE_LINK_KEY)
  const shareKeyConfigured = linkKey !== null
  const shareUrl = (linkId: string, ciphertext: string | null) => {
    const token = linkKey && ciphertext ? decryptShareToken(ciphertext, linkId, linkKey) : null
    return token ? `${publicEnv().NEXT_PUBLIC_APP_URL}/p/${token}` : null
  }
  const env = serverEnv()
  const domainRows = domains.data ?? []
  const activeHost = domainRows.filter((d) => d.status === "active").sort((a, b) => (a.verified_at ?? "").localeCompare(b.verified_at ?? ""))[0]?.hostname ?? null
  const published = proto.published_version_id !== null
  const sample = publicSiteUrl({ slug: "x" })
  const publishView = {
    slug: proto.site_slug,
    suggestedSlug: suggestSiteSlug(proto.lead?.name ?? proto.name),
    published,
    publishedAt: proto.published_at,
    url: published ? publicSiteUrl({ slug: proto.site_slug, primaryHost: activeHost }) : null,
    subdomainSuffix: sample ? sample.replace(/^https?:\/\/x/, "") : null,
    // O rascunho mudou depois da publicação (salvar no editor atualiza o protótipo).
    outdated: published && proto.published_at !== null && new Date(proto.updated_at).getTime() > new Date(proto.published_at).getTime() + 1000,
    domains: domainRows.map((d) => ({
      id: d.id,
      hostname: d.hostname,
      status: d.status,
      verificationToken: d.verification_token,
      lastError: d.last_error,
      lastCheckedAt: d.last_checked_at,
    })),
    cnameTarget: env.SITES_CNAME_TARGET ?? null,
    aRecords: env.SITES_A_RECORDS?.split(",").map((ip) => ip.trim()) ?? [],
  }
  const theme = themeSchema.safeParse(proto.theme)
  const appliedGuidelines = guidelinesUsed(job.data)
  const globals = z.object({ header: z.unknown(), footer: z.unknown() }).safeParse(proto.globals)
  const header = globals.success ? tree(globals.data.header, "header") : null
  const footer = globals.success ? tree(globals.data.footer, "footer") : null
  const pageList = pages.data ?? []
  const current = pageList.find((p) => p.path === pagePath) ?? pageList[0]
  const root = current ? tree(current.content, "page") : null
  const seo = current ? seoSchema.safeParse(current.seo) : null
  const steps = job.data?.steps as Record<string, { output?: { score?: number; issues?: { message: string; severity: string }[] } }> | undefined
  const audit = steps?.validation?.output

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Link href={`${base}/prototypes`} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> Protótipos
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{proto.name}</h1>
          {published ? <Badge tone="success">Publicado</Badge> : <Badge tone="primary">Rascunho</Badge>}
          <span className="ml-auto flex items-center gap-2">
            {can(ctx.role, "prototypes.delete") ? (
              <DeletePrototypeButton orgId={ctx.org.id} prototypeId={id} name={proto.name} slug={ctx.org.slug} />
            ) : null}
            {can(ctx.role, "prototypes.edit") ? (
              <Link href={`${base}/prototypes/${id}/edit`} className={buttonVariants({ size: "sm" })}>
                <PencilRuler aria-hidden /> Editar site
              </Link>
            ) : null}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Criado em {dateTime.format(new Date(proto.created_at))}
          {proto.lead_id && proto.lead ? (
            <>
              {" "}· lead{" "}
              <Link href={`${base}/leads/${proto.lead_id}`} className="text-primary-text underline underline-offset-2 hover:no-underline">
                {proto.lead.name}
              </Link>
            </>
          ) : null}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 content-start gap-4">
          {pageList.length > 1 ? (
            <nav aria-label="Páginas do protótipo" className="flex flex-wrap gap-2">
              {pageList.map((p) => (
                <Link
                  key={p.id}
                  href={`${base}/prototypes/${id}?page=${encodeURIComponent(p.path)}`}
                  aria-current={p.id === current?.id ? "page" : undefined}
                  className="rounded-md border border-border px-3 py-1 text-sm hover:bg-surface-2 aria-[current=page]:bg-surface-3 aria-[current=page]:font-medium"
                >
                  {p.title} <span className="text-muted-foreground">{p.path}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          <Alert tone="info">
            Pré-visualização do rascunho. Para trocar textos, modelos de seção, fotos, cores, fontes, SEO e pixels, use “Editar site”; para colocar no ar,
            use “Publicação”.
          </Alert>
          {theme.success && root ? (
            <SitePreview theme={theme.data} header={header} footer={footer} root={root} />
          ) : (
            <Alert tone="danger">Não foi possível exibir esta página: conteúdo em formato inesperado.</Alert>
          )}
        </div>

        <aside className="grid min-w-0 content-start gap-6" aria-label="Detalhes do protótipo">
          <PublishCard
            orgId={ctx.org.id}
            prototypeId={id}
            insightsHref={`${base}/prototypes/${id}/insights`}
            canPublish={can(ctx.role, "prototypes.publish")}
            view={publishView}
          />
          <ShareCard
            orgId={ctx.org.id}
            prototypeId={id}
            canShare={canShareLinks}
            links={(shareLinks.data ?? []).map((l) => ({
              id: l.id,
              createdAt: l.created_at,
              expiresAt: l.expires_at,
              expired: isPast(l.expires_at),
              revokedAt: l.revoked_at,
              viewCount: l.view_count,
              lastViewedAt: l.last_viewed_at,
              // Link completo só para quem pode compartilhar e só enquanto ativo; o cifrado não sai do servidor.
              url: canShareLinks && !l.revoked_at && !isPast(l.expires_at) ? shareUrl(l.id, l.token_ciphertext) : null,
            }))}
            recoverable={shareKeyConfigured}
          />

          {appliedGuidelines ? (
            <Card>
              <CardHeader>
                <CardTitle>Diretrizes aplicadas</CardTitle>
                <CardDescription>Orientações da agência que a IA recebeu nesta geração.</CardDescription>
              </CardHeader>
              <CardContent className="pt-5 text-sm">
                {appliedGuidelines.length > 0 ? (
                  <ul className="grid list-disc gap-1 pl-4">
                    {appliedGuidelines.map((g) => (
                      <li key={g.id}>{g.title}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">Nenhuma diretriz se aplicava a este lead.</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          {seo?.success ? (
            <Card>
              <CardHeader>
                <CardTitle>SEO da página</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 pt-5 text-sm">
                <p className="font-medium break-words">{seo.data.title}</p>
                <p className="text-muted-foreground break-words">{seo.data.description}</p>
              </CardContent>
            </Card>
          ) : null}

          {theme.success ? (
            <Card>
              <CardHeader>
                <CardTitle>Identidade visual</CardTitle>
                <CardDescription>
                  {fontLabel(theme.data.typography.heading)} / {fontLabel(theme.data.typography.body)}
                  {theme.data.layout ? ` · ${layoutSummary(theme.data.layout)}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <ul className="grid grid-cols-5 gap-2" aria-label="Paleta de cores">
                  {Object.entries(theme.data.colors).map(([role, hex]) => (
                    <li key={role} className="grid gap-1 text-center">
                      <span className="h-8 rounded-md border border-border" style={{ background: hex }} />
                      <span className="truncate text-2xs text-muted-foreground" title={`${role}: ${hex}`}>
                        {role}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {audit ? (
            <Card>
              <CardHeader>
                <CardTitle>Qualidade</CardTitle>
                <CardDescription>Verificação automática de SEO e acessibilidade.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 pt-5 text-sm">
                <p>
                  Pontuação: <span className="font-semibold tabular-nums">{audit.score ?? "—"}</span>/100
                </p>
                {(audit.issues ?? []).length > 0 ? (
                  <ul className="grid list-disc gap-1 pl-4 text-muted-foreground">
                    {(audit.issues ?? []).slice(0, 8).map((i, n) => (
                      <li key={n}>{i.message}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">Nenhum alerta.</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Versões</CardTitle>
              {job.data && Number(job.data.cost_micros) > 0 ? <CardDescription>Custo de IA da geração: {formatUsd(Number(job.data.cost_micros))}</CardDescription> : null}
            </CardHeader>
            <CardContent className="pt-5">
              <ol className="grid gap-2 text-sm">
                {(versions.data ?? []).map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-2">
                    <span>
                      v{v.number} · {REASONS[v.reason] ?? v.reason}
                      {v.id === proto.current_version_id ? (
                        <Badge tone="success" className="ml-1.5">
                          Atual
                        </Badge>
                      ) : null}
                    </span>
                    <time dateTime={v.created_at} className="text-xs text-muted-foreground">
                      {dateTime.format(new Date(v.created_at))}
                    </time>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
