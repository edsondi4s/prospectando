"use client"

import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { BarChart3, Copy, ExternalLink, Globe, Plus, RefreshCw, Rocket, Settings2, Trash2, Undo2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { addDomainAction, checkDomainAction, publishSiteAction, removeDomainAction, unpublishSiteAction } from "@/server/publish-actions"

export interface DomainView {
  id: string
  hostname: string
  status: "pending" | "verifying" | "active" | "failed"
  verificationToken: string
  lastError: string | null
  lastCheckedAt: string | null
}

export interface PublishView {
  /** Endereço reservado (mesmo fora do ar). */
  slug: string | null
  suggestedSlug: string
  published: boolean
  publishedAt: string | null
  /** Endereço público atual (domínio ativo ou subdomínio). */
  url: string | null
  /** Sufixo do subdomínio, ex.: ".meusites.com.br" ou ".localhost:3000". */
  subdomainSuffix: string | null
  /** Há alterações salvas no editor depois da última publicação. */
  outdated: boolean
  /** A primeira publicação exige assinatura em dia do cliente. */
  subscriptionLive: boolean
  domains: DomainView[]
  cnameTarget: string | null
  aRecords: string[]
}

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

const STATUS: Record<DomainView["status"], { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  pending: { label: "Aguardando DNS", tone: "neutral" },
  verifying: { label: "Verificando", tone: "warning" },
  active: { label: "Ativo", tone: "success" },
  failed: { label: "Não verificado", tone: "danger" },
}

function CopyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <button
        type="button"
        className="flex min-w-0 items-center gap-1.5 rounded border border-border bg-surface-2 px-2 py-1 text-left font-mono text-xs break-all hover:bg-surface-3"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(
            () => toast.success("Copiado."),
            () => toast.error("Não foi possível copiar."),
          )
        }}
        aria-label={`Copiar ${label}: ${value}`}
      >
        <span className="min-w-0 flex-1">{value}</span>
        <Copy aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
    </div>
  )
}

/** Instruções de DNS de um domínio: TXT de verificação + apontamento. */
function DnsSteps({ domain, cnameTarget, aRecords }: { domain: DomainView; cnameTarget: string | null; aRecords: string[] }) {
  return (
    <ol className="grid list-decimal gap-2 pl-4 text-xs text-muted-foreground">
      <li>
        <div className="grid gap-1.5">
        <span>No painel do domínio (Registro.br, GoDaddy, Cloudflare…), crie um registro <strong className="text-foreground">TXT</strong>:</span>
        <CopyValue label="Nome" value={`_leadstudio.${domain.hostname}`} />
        <CopyValue label="Valor" value={`leadstudio-verify=${domain.verificationToken}`} />
        </div>
      </li>
      <li>
        <div className="grid gap-1.5">
        {cnameTarget ? (
          <>
            <span>
              Aponte <strong className="text-foreground">{domain.hostname}</strong> com um registro <strong className="text-foreground">CNAME</strong>:
            </span>
            <CopyValue label="Destino" value={cnameTarget} />
          </>
        ) : null}
        {aRecords.length > 0 ? (
          <>
            <span>{cnameTarget ? "Domínio sem www (não aceita CNAME)? Use registro(s) " : "Aponte o domínio com registro(s) "}<strong className="text-foreground">A</strong>:</span>
            {aRecords.map((ip) => (
              <CopyValue key={ip} label="Valor" value={ip} />
            ))}
          </>
        ) : null}
        {!cnameTarget && aRecords.length === 0 ? (
          <span>Aponte o domínio para o servidor onde o LeadStudio está hospedado (destino ainda não configurado: SITES_CNAME_TARGET).</span>
        ) : null}
        </div>
      </li>
      <li>Clique em “Verificar”. A propagação do DNS pode levar de minutos a algumas horas.</li>
    </ol>
  )
}

export function PublishCard({
  orgId,
  prototypeId,
  insightsHref,
  canPublish,
  view,
  settingsHref,
  showDomains = true,
  beforePublish,
}: {
  orgId: string
  prototypeId: string
  insightsHref: string
  canPublish: boolean
  view: PublishView
  /** Link para as configurações do site (só aparece com o site no ar). */
  settingsHref?: string
  /** Domínio próprio (fica nas configurações do site). */
  showDomains?: boolean
  /** Antes de publicar (ex.: gravar alterações pendentes). false cancela. */
  beforePublish?: () => Promise<boolean>
}) {
  const router = useRouter()
  const [pending, start] = React.useTransition()
  const [slug, setSlug] = React.useState(view.slug ?? view.suggestedSlug)
  const [slugError, setSlugError] = React.useState<string | null>(null)
  const [hostname, setHostname] = React.useState("")
  const [hostError, setHostError] = React.useState<string | null>(null)
  const [openDomain, setOpenDomain] = React.useState<string | null>(null)

  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string> }>, after?: () => void) =>
    start(async () => {
      const res = await fn()
      if (res.ok) {
        if (res.message) toast.success(res.message)
        after?.()
        router.refresh()
      } else toast.error(res.error ?? "Não foi possível concluir.")
    })

  const publish = () => {
    setSlugError(null)
    start(async () => {
      if (beforePublish && !(await beforePublish())) return
      const res = await publishSiteAction({ orgId, prototypeId, slug })
      if (res.ok) {
        toast.success(res.message ?? "Site publicado.")
        router.refresh()
      } else {
        setSlugError(res.fieldErrors?.slug ?? null)
        toast.error(res.error)
      }
    })
  }

  const addDomain = () => {
    setHostError(null)
    start(async () => {
      const res = await addDomainAction({ orgId, prototypeId, hostname })
      if (res.ok) {
        toast.success(res.message ?? "Domínio adicionado.")
        setHostname("")
        setOpenDomain(res.data.id)
        router.refresh()
      } else {
        setHostError(res.fieldErrors?.hostname ?? res.error)
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Publicação
          {view.published ? <Badge tone="success">No ar</Badge> : view.slug ? <Badge tone="neutral">Fora do ar</Badge> : null}
        </CardTitle>
        <CardDescription>
          {view.published
            ? `Publicado em ${view.publishedAt ? dateTime.format(new Date(view.publishedAt)) : "—"}. Mudanças no editor só vão ao ar quando você publicar de novo.`
            : "Coloque o site no ar num endereço próprio. Depois de publicado, liberamos as configurações: domínio, SEO, ícone, pixels e velocidade."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-5">
        {view.published && view.url ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" asChild>
              <a href={view.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden /> Abrir site
              </a>
            </Button>
            <Button size="sm" variant="secondary" asChild>
              <Link href={insightsHref}>
                <BarChart3 aria-hidden /> Métricas
              </Link>
            </Button>
            {settingsHref ? (
              <Button size="sm" asChild>
                <Link href={settingsHref}>
                  <Settings2 aria-hidden /> Configurações do site
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
        {view.published && view.outdated ? (
          <p className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs">Há alterações salvas (no editor ou nas configurações) que ainda não estão no ar.</p>
        ) : null}

        {canPublish && !view.published && !view.subscriptionLive ? (
          <p className="rounded-md border border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
            O site só pode ser publicado depois que o cliente assinar pelo botão “Quero este site” da prévia e o pagamento for confirmado.
            Envie a proposta com o link da prévia.
          </p>
        ) : canPublish ? (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              publish()
            }}
          >
            <Field
              id="site-slug"
              label="Endereço"
              error={slugError ?? undefined}
              description={view.subdomainSuffix ? `${slug || "endereco"}${view.subdomainSuffix}` : "Este ambiente ainda não tem um domínio padrão para os sites. Você pode publicar e, depois, ligar o domínio do cliente em Configurações do site → Domínio. Para todo site ganhar um endereço automático (ex.: endereco.seudominio.com.br), configure o domínio dos sites (docs/DEPLOY.md)."}
            >
              {(p) => (
                <Input
                  {...p}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  maxLength={40}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono text-sm"
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" loading={pending}>
                <Rocket aria-hidden /> {view.published ? "Publicar alterações" : "Publicar site"}
              </Button>
              {view.published ? (
                <Button type="button" size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => unpublishSiteAction({ orgId, prototypeId }))}>
                  <Undo2 aria-hidden /> Tirar do ar
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}

        {showDomains ? <section className="grid gap-3 border-t border-border pt-4" aria-labelledby="domains-title">
          <h3 id="domains-title" className="flex items-center gap-1.5 text-sm font-semibold">
            <Globe aria-hidden className="size-4" /> Domínio próprio
          </h3>
          {view.domains.length === 0 ? <p className="text-xs text-muted-foreground">Use o domínio do cliente, como www.seucliente.com.br.</p> : null}
          <ul className="grid gap-3" aria-label="Domínios">
            {view.domains.map((d) => {
              const s = STATUS[d.status]
              const expanded = openDomain === d.id || d.status !== "active"
              return (
                <li key={d.id} className="grid min-w-0 gap-2 rounded-lg border border-border p-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" title={d.hostname}>
                      {d.hostname}
                    </span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  {d.status === "failed" && d.lastError ? <p className="text-xs text-danger-text">{d.lastError}</p> : null}
                  {d.lastCheckedAt ? <p className="text-2xs text-muted-foreground">Última verificação: {dateTime.format(new Date(d.lastCheckedAt))}</p> : null}
                  {expanded ? <DnsSteps domain={d} cnameTarget={view.cnameTarget} aRecords={view.aRecords} /> : null}
                  {canPublish ? (
                    <div className="flex flex-wrap gap-2">
                      {d.status !== "active" ? (
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => checkDomainAction({ orgId, prototypeId, domainId: d.id }))}>
                          <RefreshCw aria-hidden /> Verificar
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setOpenDomain(openDomain === d.id ? null : d.id)}>
                          {openDomain === d.id ? "Ocultar DNS" : "Ver DNS"}
                        </Button>
                      )}
                      <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => removeDomainAction({ orgId, prototypeId, domainId: d.id }))}>
                        <Trash2 aria-hidden /> Remover
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {canPublish && view.domains.length < 5 ? (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                addDomain()
              }}
            >
              <Field id="site-domain" label="Adicionar domínio" error={hostError ?? undefined}>
                {(p) => (
                  <Input
                    {...p}
                    value={hostname}
                    onChange={(e) => setHostname(e.target.value)}
                    placeholder="www.seucliente.com.br"
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                    maxLength={253}
                    className="font-mono text-sm"
                  />
                )}
              </Field>
              <Button type="submit" size="sm" variant="secondary" disabled={!hostname.trim()} loading={pending}>
                <Plus aria-hidden /> Adicionar
              </Button>
            </form>
          ) : null}
        </section> : null}
      </CardContent>
    </Card>
  )
}
