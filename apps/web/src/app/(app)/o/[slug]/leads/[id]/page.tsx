import { recommendedTemplates } from "@leadstudio/site-schema"
import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { Avatar } from "@leadstudio/ui/avatar"
import { Badge } from "@leadstudio/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { ArrowLeft, ExternalLink, Globe, MapPin, Phone, Star } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { GenerationPanel } from "@/components/generation/generation-panel"
import { toJobView } from "@/components/generation/job-view"
import { ScoreBadge } from "@/components/leads/lead-badges"
import {
  DeleteLeadButton,
  DeleteNoteButton,
  DoNotContactBadge,
  LeadEditForm,
  NoteComposer,
  OwnerSelect,
  ReminderComposer,
  ReminderToggle,
  RestoreLeadButton,
  StageSelect,
  TagEditor,
} from "@/components/leads/lead-widgets"
import { requireOrg } from "@/lib/auth"
import { generatorAvailable, generatorProblem, getGeneratorStatus } from "@/lib/generation"
import { getModelChoice } from "@/lib/model-choice"
import { getMembers, getStages, getTags, SOURCE_LABELS } from "@/lib/leads"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Lead" }

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" })

interface ScoreFactorView {
  key: string
  label: string
  points: number
}

function readBreakdown(value: unknown): ScoreFactorView[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((f: unknown) => {
    if (typeof f !== "object" || f === null) return []
    const { key, label, points } = f as Record<string, unknown>
    return typeof key === "string" && typeof label === "string" && typeof points === "number" ? [{ key, label, points }] : []
  })
}

/** Server Component: avaliado uma vez por requisição. */
function isOverdue(remindAt: string, doneAt: string | null): boolean {
  return doneAt === null && new Date(remindAt).getTime() < Date.now()
}

const AUTO_REASONS: Record<string, string> = {
  generation_started: "geração do site iniciada",
  generation_failed: "a geração falhou",
  prototype_ready: "protótipo pronto",
  prototype_deleted: "protótipo excluído",
  share_link_created: "link do protótipo criado",
  site_published: "site publicado",
  site_unpublished: "site tirado do ar",
  proposal_sent: "proposta enviada",
  subscription_paid: "assinatura paga",
}

function activityText(type: string, payload: unknown): string {
  const p = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {}
  switch (type) {
    case "created":
      return `criou o lead (${SOURCE_LABELS[String(p.source)] ?? "origem desconhecida"})`
    case "stage_changed":
      return p.auto === true
        ? `foi para “${String(p.to_name ?? p.to)}” automaticamente (${AUTO_REASONS[String(p.reason)] ?? "atualização do sistema"})`
        : `moveu de “${String(p.from_name ?? p.from)}” para “${String(p.to_name ?? p.to)}”`
    case "owner_changed":
      return p.to ? "alterou o responsável" : "removeu o responsável"
    case "note_added":
      return "adicionou uma nota"
    case "updated":
      return "atualizou os dados"
    case "deleted":
      return "excluiu o lead"
    case "restored":
      return "restaurou o lead"
    case "generation_requested":
      return "solicitou a geração de um site"
    case "generation_succeeded":
      return "concluiu a geração do site"
    case "generation_failed":
      return "teve a geração do site interrompida por erro"
    case "proposal_sent":
      return `enviou uma proposta por ${p.channel === "whatsapp" ? "WhatsApp" : "e-mail"}`
    case "subscription_started":
      return "registrou: o cliente assinou o site e o pagamento foi confirmado"
    case "subscription_ended":
      return "registrou: a assinatura do site deixou de estar em dia"
    case "prototype_viewed":
      return "registrou: o cliente abriu o protótipo pelo link compartilhado"
    default:
      return type
  }
}

export default async function LeadPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const ctx = await requireOrg(slug, "leads.read")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()

  const { data: lead } = await supabase
    .from("leads")
    .select("*, card:pipeline_cards(id, stage_id, entered_stage_at), lead_tags(tag:tags(id, name, color))")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle()
  if (!lead) notFound()

  const [stages, members, tags, notes, activities, reminders, latestJob, budget, generator, guidelines] = await Promise.all([
    getStages(ctx.org.id),
    getMembers(ctx.org.id),
    getTags(ctx.org.id),
    supabase
      .from("lead_notes")
      .select("id, body, created_at, author_id, author:profiles(full_name, email)")
      .eq("organization_id", ctx.org.id)
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("lead_activities")
      .select("id, type, payload, created_at, actor:profiles(full_name, email)")
      .eq("organization_id", ctx.org.id)
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("reminders")
      .select("id, remind_at, note, done_at, user_id")
      .eq("organization_id", ctx.org.id)
      .eq("lead_id", id)
      .order("done_at", { ascending: true, nullsFirst: true })
      .order("remind_at", { ascending: true })
      .limit(50),
    supabase
      .from("generation_jobs")
      .select("id, status, steps, error_message, prototype_id, cost_micros, created_at, engine, input")
      .eq("organization_id", ctx.org.id)
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("ai_budget_status", { p_org: ctx.org.id }),
    getGeneratorStatus(),
    supabase
      .from("generation_guidelines")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.org.id)
      .eq("enabled", true),
  ])
  const { count: siteCount } = await supabase
    .from("prototypes")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ctx.org.id)
    .eq("lead_id", id)
  const budgetRow = budget.data?.[0]
  // Escolha de modelo: Gemini e/ou OpenRouter no worker (com a Anthropic, usa o modelo do ambiente).
  const modelChoice = await getModelChoice(generator)

  const canWrite = can(ctx.role, "leads.write")
  const canAssign = can(ctx.role, "leads.assign")
  const canDelete = can(ctx.role, "leads.delete")
  const deleted = lead.deleted_at !== null
  const stage = stages.find((s) => s.id === lead.card?.stage_id)
  const owner = members.find((m) => m.userId === lead.owner_id)
  const memberName = new Map(members.map((m) => [m.userId, m.name]))
  const leadTags = lead.lead_tags.flatMap((t) => (t.tag ? [t.tag] : []))
  const breakdown = readBreakdown(lead.score_breakdown)
  const base = `/o/${ctx.org.slug}`
  const location = [lead.city, lead.state].filter(Boolean).join(" - ")

  return (
    <div className="grid gap-6">
      <div className="grid gap-4">
        <Link href={`${base}/leads`} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> Leads
        </Link>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid min-w-0 gap-2">
            <h1 className="font-display font-medium tracking-[-0.02em] text-[28px] leading-tight break-words">{lead.name}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <ScoreBadge score={lead.opportunity_score} />
              {lead.niche ? <Badge>{lead.niche}</Badge> : null}
              <Badge>{SOURCE_LABELS[lead.source] ?? lead.source}</Badge>
              {lead.do_not_contact ? <DoNotContactBadge /> : null}
              {location ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin aria-hidden className="size-3.5" /> {location}
                </span>
              ) : null}
            </div>
          </div>
          {canDelete ? (
            <div className="flex shrink-0 gap-2">
              {deleted ? <RestoreLeadButton orgId={ctx.org.id} leadId={lead.id} /> : null}
              <DeleteLeadButton
                orgId={ctx.org.id}
                leadId={lead.id}
                slug={ctx.org.slug}
                name={lead.name}
                sites={siteCount ?? 0}
                trashed={deleted}
              />
            </div>
          ) : null}
        </div>
        {deleted ? <Alert tone="warning">Este lead está na lixeira e não aparece nas listagens nem no pipeline.</Alert> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Dados da empresa</CardTitle>
              <CardDescription>
                {lead.source === "openstreetmap"
                  ? "Importado do OpenStreetMap. Edições feitas aqui passam a ser dados da sua organização."
                  : lead.source === "google_places"
                  ? "Importado do Google Places. Edições feitas aqui passam a ser dados da sua organização."
                  : "Cadastro manual."}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <LeadEditForm
                orgId={ctx.org.id}
                leadId={lead.id}
                readOnly={!canWrite || deleted}
                values={{
                  name: lead.name,
                  niche: lead.niche ?? "",
                  category: lead.category ?? "",
                  websiteUrl: lead.website_url ?? "",
                  phone: lead.phone_display ?? lead.phone_e164 ?? "",
                  email: lead.email ?? "",
                  address: lead.address ?? "",
                  city: lead.city ?? "",
                  state: lead.state ?? "",
                  doNotContact: lead.do_not_contact,
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notas</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-5 pt-5">
              {canWrite && !deleted ? <NoteComposer orgId={ctx.org.id} leadId={lead.id} /> : null}
              {(notes.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma nota registrada.</p>
              ) : (
                <ul className="grid gap-3">
                  {(notes.data ?? []).map((note) => {
                    const author = note.author?.full_name || note.author?.email || "Ex-membro"
                    const canRemove = note.author_id === ctx.user.id || canDelete
                    return (
                      <li key={note.id} className="rounded-lg border border-border bg-surface-2/50 p-3">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{author}</span> · {dateTime.format(new Date(note.created_at))}
                          </p>
                          {canRemove ? <DeleteNoteButton orgId={ctx.org.id} noteId={note.id} /> : null}
                        </div>
                        <p className="text-sm break-words whitespace-pre-wrap">{note.body}</p>
                      </li>
                    )
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Histórico</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <ol className="grid gap-3 border-l border-border pl-4">
                {(activities.data ?? []).map((a) => (
                  <li key={a.id} className="relative text-sm">
                    <span aria-hidden className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-background bg-primary" />
                    <span className="font-medium">{a.actor?.full_name || a.actor?.email || "Sistema"}</span>{" "}
                    <span className="text-muted-foreground">{activityText(a.type, a.payload)}</span>
                    <time dateTime={a.created_at} className="block text-xs text-muted-foreground">
                      {dateTime.format(new Date(a.created_at))}
                    </time>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <aside className="grid content-start gap-6" aria-label="Resumo do lead">
          <Card>
            <CardHeader>
              <CardTitle>Pipeline</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 pt-5">
              {lead.card && stage ? (
                <div className="grid gap-2">
                  <StageSelect
                    orgId={ctx.org.id}
                    cardId={lead.card.id}
                    stageId={stage.id}
                    stages={stages}
                    disabled={!canWrite || deleted}
                  />
                  <p className="text-xs text-muted-foreground">Neste estágio desde {dateTime.format(new Date(lead.card.entered_stage_at))}.</p>
                </div>
              ) : null}
              <div className="grid gap-2">
                <p className="text-sm font-medium">Responsável</p>
                {canAssign && !deleted ? (
                  <OwnerSelect orgId={ctx.org.id} leadId={lead.id} ownerId={lead.owner_id} members={members} />
                ) : owner ? (
                  <span className="flex items-center gap-2 text-sm">
                    <Avatar name={owner.name} className="size-6" /> {owner.name}
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground">Sem responsável</span>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Site</CardTitle>
              <CardDescription>Protótipo gerado com IA a partir dos dados do lead.</CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <GenerationPanel
                orgId={ctx.org.id}
                slug={ctx.org.slug}
                leadId={lead.id}
                job={latestJob.data ? toJobView(latestJob.data) : null}
                canRequest={can(ctx.role, "generation.request")}
                generatorAvailable={generatorAvailable(generator)}
                budget={budgetRow ? { usedMicros: Number(budgetRow.used_micros), budgetMicros: Number(budgetRow.budget_micros) } : null}
                leadDeleted={deleted}
                activeGuidelines={guidelines.count ?? 0}
                generatorProblem={can(ctx.role, "generation.request") ? generatorProblem(generator) : null}
                modelChoice={modelChoice}
                recommended={recommendedTemplates({ niche: lead.niche, category: lead.category, name: lead.name })}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Contato</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 pt-5 text-sm">
              {lead.phone_e164 ? (
                <a href={`tel:${lead.phone_e164}`} className="inline-flex items-center gap-2 hover:underline">
                  <Phone aria-hidden className="size-4 text-muted-foreground" /> {lead.phone_display ?? lead.phone_e164}
                </a>
              ) : null}
              {lead.website_url ? (
                <a href={lead.website_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-w-0 items-center gap-2 hover:underline">
                  <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{lead.website_url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
                </a>
              ) : (
                <p className="text-muted-foreground">Sem website</p>
              )}
              {lead.rating !== null ? (
                <p className="inline-flex items-center gap-2">
                  <Star aria-hidden className="size-4 text-muted-foreground" />
                  {lead.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1 })} ({(lead.ratings_count ?? 0).toLocaleString("pt-BR")} avaliações)
                </p>
              ) : null}
              {lead.google_maps_url ? (
                <a href={lead.google_maps_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-2 text-primary-text hover:underline">
                  <ExternalLink aria-hidden className="size-4" /> Ver no Google Maps
                </a>
              ) : null}
              {lead.latitude !== null && lead.longitude !== null ? (
                <a
                  href={`https://www.openstreetmap.org/?mlat=${lead.latitude}&mlon=${lead.longitude}#map=18/${lead.latitude}/${lead.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-2 text-primary-text hover:underline"
                >
                  <ExternalLink aria-hidden className="size-4" /> Ver no OpenStreetMap
                </a>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Score de oportunidade</CardTitle>
              <CardDescription>Versão {lead.score_version} do cálculo.</CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              {breakdown.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum fator pontuado.</p>
              ) : (
                <ul className="grid gap-1.5 text-sm">
                  {breakdown.map((f) => (
                    <li key={`${f.key}-${f.label}`} className="flex justify-between gap-2">
                      <span>{f.label}</span>
                      <span className="tabular-nums text-muted-foreground">+{f.points}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tags</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <TagEditor
                orgId={ctx.org.id}
                leadId={lead.id}
                tags={leadTags}
                suggestions={tags.filter((t) => !leadTags.some((lt) => lt.id === t.id)).map((t) => t.name)}
                canEdit={canWrite && !deleted}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Lembretes</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 pt-5">
              {(reminders.data ?? []).length ? (
                <ul className="grid gap-2">
                  {(reminders.data ?? []).map((r) => {
                    const overdue = isOverdue(r.remind_at, r.done_at)
                    return (
                      <li key={r.id} className="flex items-start justify-between gap-2 rounded-lg border border-border p-2.5">
                        <div className="min-w-0 text-sm">
                          <p className={r.done_at ? "text-muted-foreground line-through" : ""}>{r.note}</p>
                          <p className="text-xs text-muted-foreground">
                            {dateTime.format(new Date(r.remind_at))} · {memberName.get(r.user_id) ?? "Membro"}
                            {overdue ? (
                              <Badge tone="danger" className="ml-1.5">
                                Vencido
                              </Badge>
                            ) : null}
                          </p>
                        </div>
                        {r.user_id === ctx.user.id || canAssign ? (
                          <ReminderToggle orgId={ctx.org.id} reminderId={r.id} done={r.done_at !== null} label={r.note} />
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhum lembrete.</p>
              )}
              {canWrite && !deleted ? (
                <ReminderComposer
                  orgId={ctx.org.id}
                  leadId={lead.id}
                  members={members}
                  currentUserId={ctx.user.id}
                  canAssignOthers={canAssign}
                />
              ) : null}
              <p className="text-xs text-muted-foreground">Lembretes aparecem aqui e no painel.</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
