import { guidelinesForSegment, jobGuidelinesSchema, type JobGuideline } from "@leadstudio/ai/guidelines"
import { nodeTreeSchema, themeSchema, type SiteNode } from "@leadstudio/site-schema"
import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { buttonVariants } from "@leadstudio/ui/button"
import { ArrowLeft, Lock, Package, PencilRuler, Settings2 } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { formatUsd } from "@/components/generation/job-view"
import { PublishCard } from "@/components/prototypes/publish-card"
import { ShareCard } from "@/components/prototypes/share-card"
import { SiteClientsCard } from "@/components/prototypes/site-clients-card"
import { fontLabel, SitePreview } from "@/components/prototypes/site-preview"
import { requireOrg } from "@/lib/auth"
import { serverEnv } from "@/lib/env"
import { appOrigin } from "@/lib/request-origin"
import { ensureShareLink } from "@/lib/share-links"
import { decryptShareToken, shareKey } from "@/lib/share-token"
import { loadPublishView } from "@/lib/site-workspace"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"
import { DeletePrototypeButton } from "@/components/prototypes/delete-prototypes"
import { SendProposalButton } from "@/components/billing/send-proposal"
import { SiteBillingCard } from "@/components/billing/site-billing-card"
import { subscriptionLive } from "@/lib/billing/format"
import { isEmailConfigured } from "@/lib/email"
import { getMyProfile } from "@/lib/profile"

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
    .select("id, name, status, theme, globals, created_at, lead_id, current_version_id, billing_plan_id, billing_required, lead:leads(name, email, phone_e164, phone_display, do_not_contact)")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) notFound()

  const canSeeBilling = can(ctx.role, "billing.read")
  const loadShareLinks = () =>
    supabase
      .from("prototype_share_links")
      .select("id, created_at, expires_at, revoked_at, view_count, last_viewed_at, token_ciphertext")
      .eq("organization_id", ctx.org.id)
      .eq("prototype_id", id)
      .order("created_at", { ascending: false })
      .limit(20)
  const [pages, versions, job, shareLinks, plans, templates, account, subscription, profile] = await Promise.all([
    supabase.from("prototype_pages").select("id, path, title, position, content, seo").eq("prototype_id", id).order("position"),
    supabase.from("prototype_versions").select("id, number, reason, created_at").eq("prototype_id", id).order("number", { ascending: false }),
    supabase.from("generation_jobs").select("cost_micros, steps, finished_at, engine, guidelines").eq("prototype_id", id).maybeSingle(),
    loadShareLinks(),
    supabase.from("billing_plans").select("id, name, amount_cents, billing_interval").eq("organization_id", ctx.org.id).eq("active", true).order("amount_cents"),
    supabase.from("proposal_templates").select("id, name, email_subject, email_body, whatsapp_body, is_default").eq("organization_id", ctx.org.id).order("name"),
    canSeeBilling ? supabase.from("billing_accounts").select("charges_enabled").eq("organization_id", ctx.org.id).maybeSingle() : Promise.resolve({ data: null }),
    canSeeBilling
      ? supabase
          .from("subscriptions")
          .select("status, amount_cents, billing_interval, current_period_end, grace_until, activated_at")
          .eq("organization_id", ctx.org.id)
          .eq("prototype_id", id)
          .neq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    getMyProfile(),
  ])
  const planOptions = (plans.data ?? []).map((p) => ({ id: p.id, name: p.name, amountCents: p.amount_cents, interval: p.billing_interval }))
  const sub = subscription.data

  const canShareLinks = can(ctx.role, "generation.request")
  // O protótipo já tem um link pronto para mandar ao cliente (sem precisar criar).
  let linkRows = shareLinks.data ?? []
  if (canShareLinks && proto.status !== "generating" && (await ensureShareLink(supabase, id, linkRows))) {
    linkRows = (await loadShareLinks()).data ?? linkRows
  }
  const linkKey = shareKey(serverEnv().SHARE_LINK_KEY)
  const shareKeyConfigured = linkKey !== null
  const origin = await appOrigin()
  const siteClients = await supabase
    .from("site_clients")
    .select("id, email, name, accepted_at")
    .eq("prototype_id", id)
    .eq("organization_id", ctx.org.id)
    .is("revoked_at", null)
    .order("created_at")
  const shareUrl = (linkId: string, ciphertext: string | null) => {
    const token = linkKey && ciphertext ? decryptShareToken(ciphertext, linkId, linkKey) : null
    return token ? `${origin}/p/${token}` : null
  }
  const [publishView, catalogStatus] = await Promise.all([
    loadPublishView(supabase, ctx.org.id, id),
    supabase.rpc("catalog_agency_status", { p_prototype: id }),
  ])
  const catalogLocked = catalogStatus.data === "locked"
  if (!publishView) notFound()
  const published = publishView.published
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
            {published && can(ctx.role, "prototypes.edit") ? (
              <Link href={`${base}/prototypes/${id}/settings`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                <Settings2 aria-hidden /> Configurações
              </Link>
            ) : null}
            {proto.lead_id && proto.lead && can(ctx.role, "proposals.send") ? (
              <SendProposalButton
                orgId={ctx.org.id}
                orgName={ctx.org.name}
                sellerName={profile?.full_name || ctx.user.email || ""}
                leadId={proto.lead_id}
                leadName={proto.lead.name}
                leadEmail={proto.lead.email}
                leadPhone={proto.lead.phone_e164 ?? proto.lead.phone_display}
                doNotContact={proto.lead.do_not_contact}
                prototypeId={id}
                emailConfigured={isEmailConfigured()}
                paymentsReady={account.data?.charges_enabled ?? true}
                currentPlanId={proto.billing_plan_id}
                plans={planOptions}
                templates={(templates.data ?? []).map((t) => ({
                  id: t.id,
                  name: t.name,
                  subject: t.email_subject,
                  emailBody: t.email_body,
                  whatsappBody: t.whatsapp_body,
                  isDefault: t.is_default,
                }))}
              />
            ) : null}
            {can(ctx.role, "prototypes.edit") ? (
              <Link href={`${base}/prototypes/${id}/catalog`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                {catalogLocked ? <Lock aria-hidden /> : <Package aria-hidden />} Catálogo
              </Link>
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
            Pré-visualização do rascunho. Textos, seções, fotos, cores e fontes ficam em “Editar site”. Depois de publicar, domínio, SEO, ícone, pixels e
            velocidade ficam em “Configurações do site”.
          </Alert>
          {theme.success && root ? (
            <SitePreview theme={theme.data} header={header} footer={footer} root={root} />
          ) : (
            <Alert tone="danger">Não foi possível exibir esta página: conteúdo em formato inesperado.</Alert>
          )}
        </div>

        <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6" aria-label="Detalhes do protótipo">
          <ShareCard
            orgId={ctx.org.id}
            prototypeId={id}
            canShare={canShareLinks}
            links={linkRows.map((l) => ({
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
            whatsappPhone={proto.lead?.do_not_contact ? null : (proto.lead?.phone_e164 ?? proto.lead?.phone_display)}
            siteName={proto.name}
          />
          <PublishCard
            orgId={ctx.org.id}
            prototypeId={id}
            insightsHref={`${base}/prototypes/${id}/insights`}
            canPublish={can(ctx.role, "prototypes.publish")}
            view={publishView}
            showDomains={false}
            settingsHref={published && can(ctx.role, "prototypes.edit") ? `${base}/prototypes/${id}/settings` : undefined}
          />
          {canSeeBilling ? (
            <SiteBillingCard
              orgId={ctx.org.id}
              prototypeId={id}
              canManage={canSeeBilling}
              billingHref={`${base}/settings/billing`}
              subscriptionsHref={`${base}/subscriptions`}
              paymentsReady={account.data?.charges_enabled ?? false}
              planId={proto.billing_plan_id}
              required={proto.billing_required}
              plans={planOptions}
              subscription={
                sub
                  ? {
                      status: sub.status,
                      live: subscriptionLive({ status: sub.status, activated_at: sub.activated_at, grace_until: sub.grace_until }),
                      amountCents: sub.amount_cents,
                      interval: sub.billing_interval,
                      periodEnd: sub.current_period_end,
                      graceUntil: sub.grace_until,
                    }
                  : null
              }
            />
          ) : null}
          {can(ctx.role, "prototypes.edit") || can(ctx.role, "clients.manage") ? (
            <SiteClientsCard
              prototypeId={id}
              siteName={proto.name}
              portalUrl={`${origin}/cliente`}
              canManage={can(ctx.role, "clients.manage")}
              clients={(siteClients.data ?? []).map((c) => ({ id: c.id, email: c.email, name: c.name, accepted: Boolean(c.accepted_at) }))}
              defaultEmail={proto.lead?.email}
              defaultName={proto.lead?.name}
              whatsappPhone={proto.lead?.phone_e164 ?? proto.lead?.phone_display}
            />
          ) : null}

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
