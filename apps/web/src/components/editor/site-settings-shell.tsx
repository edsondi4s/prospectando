"use client"

import type { AssetImage, SiteDocument, SiteSettings } from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button, buttonVariants } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { toast } from "@leadstudio/ui/toaster"
import { ArrowLeft, Briefcase, ExternalLink, Globe, PencilRuler, Rocket, Search, Share2, Tags, Zap } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { PublishCard, type PublishView } from "@/components/prototypes/publish-card"
import { publishSiteAction } from "@/server/publish-actions"
import { PerformancePanel } from "./performance-panel"
import { SeoIdentityPanel } from "./seo-identity-panel"
import { SeoPanel } from "./seo-panel"
import { StatusLabel } from "./site-editor"
import { SitePanel } from "./theme-panel"
import { TrackingPanel, type IntegrationRow, type ScriptRow } from "./tracking-panel"
import { useEditor } from "./use-editor"

type Section = "publish" | "business" | "seo" | "share" | "speed" | "tracking"

const SECTIONS: { id: Section; label: string; hint: string; icon: typeof Globe }[] = [
  { id: "publish", label: "Publicação e domínio", hint: "Endereço, domínio próprio e DNS", icon: Globe },
  { id: "business", label: "Negócio", hint: "Nome, contato e endereço", icon: Briefcase },
  { id: "seo", label: "Páginas e SEO", hint: "Páginas, títulos, descrições e análise", icon: Search },
  { id: "share", label: "Ícone e compartilhamento", hint: "Favicon, meta description e imagem social", icon: Share2 },
  { id: "speed", label: "Velocidade", hint: "Imagens, fontes e animações", icon: Zap },
  { id: "tracking", label: "Pixels e scripts", hint: "Google, Meta, TikTok e scripts aprovados", icon: Tags },
]

function isSection(v: string): v is Section {
  return SECTIONS.some((s) => s.id === v)
}

export interface SiteSettingsShellProps {
  orgId: string
  slug: string
  prototypeId: string
  name: string
  document: SiteDocument
  settings: SiteSettings
  revision: number
  assets: AssetImage[]
  view: PublishView
  integrations: IntegrationRow[]
  scripts: ScriptRow[]
  permissions: { publish: boolean; integrations: boolean; scripts: boolean; approveScripts: boolean }
}

/**
 * Configurações do site publicado, separadas do editor visual. Grava como o
 * editor (salvamento automático com controle de revisão); mudanças só vão ao
 * ar ao publicar de novo.
 */
export function SiteSettingsShell(props: SiteSettingsShellProps) {
  const router = useRouter()
  const editor = useEditor({ orgId: props.orgId, prototypeId: props.prototypeId, doc: props.document, settings: props.settings, revision: props.revision })
  const [section, setSection] = useState<Section>("publish")
  const [pageId, setPageId] = useState(props.document.pages[0]?.id ?? "")
  const [assets, setAssets] = useState(props.assets)
  // Revisão que está no ar (-1 = o rascunho já tinha mudanças não publicadas). Recalculada a cada nova publicação.
  const [live, setLive] = useState({ at: props.view.publishedAt, revision: props.view.outdated ? -1 : props.revision })
  if (live.at !== props.view.publishedAt) setLive({ at: props.view.publishedAt, revision: props.view.outdated ? -1 : editor.revision })
  const liveRevision = live.revision
  const [publishing, startPublish] = useTransition()
  const base = `/o/${props.slug}/prototypes/${props.prototypeId}`
  const pending = editor.revision !== liveRevision || editor.status === "dirty" || editor.status === "saving"

  // Seção pela âncora (#seo, #tracking…), para links diretos.
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1)
      if (isSection(h)) setSection(h)
    }
    fromHash()
    window.addEventListener("hashchange", fromHash)
    return () => window.removeEventListener("hashchange", fromHash)
  }, [])

  const go = (id: Section) => {
    setSection(id)
    window.history.replaceState(null, "", `#${id}`)
  }

  const saveFirst = async () => {
    if (editor.status === "conflict") return false
    return editor.status === "saved" ? true : editor.save()
  }

  const publish = () =>
    startPublish(async () => {
      if (!props.view.slug || !(await saveFirst())) return
      const res = await publishSiteAction({ orgId: props.orgId, prototypeId: props.prototypeId, slug: props.view.slug })
      if (res.ok) {
        toast.success(res.message ?? "Alterações publicadas.")
        router.refresh()
      } else toast.error(res.error)
    })

  const onAssetAdded = (a: AssetImage) => setAssets((list) => [a, ...list])
  const current = SECTIONS.find((s) => s.id === section) ?? { label: "", hint: "" }

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> Protótipo
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="grid gap-0.5">
            <h1 className="text-xl font-semibold tracking-tight">Configurações do site</h1>
            <p className="text-sm text-muted-foreground">{props.name}</p>
          </div>
          <Badge tone="success">No ar</Badge>
          <StatusLabel status={editor.status} onRetry={() => void editor.save()} />
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {props.view.url ? (
              <a href={props.view.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
                <ExternalLink aria-hidden /> Abrir site
              </a>
            ) : null}
            <Link href={`${base}/edit`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
              <PencilRuler aria-hidden /> Editor visual
            </Link>
            {props.permissions.publish ? (
              <Button size="sm" loading={publishing} disabled={!pending || editor.status === "conflict"} onClick={publish}
                title={pending ? "Coloca no ar as alterações salvas" : "Tudo o que está salvo já está no ar"}>
                <Rocket aria-hidden /> {pending ? "Publicar alterações" : "Publicado"}
              </Button>
            ) : null}
          </span>
        </div>
        {editor.status === "conflict" ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm">
            Outra pessoa salvou este site enquanto você editava. Suas alterações não foram gravadas.
            <Button size="sm" onClick={() => window.location.reload()}>Recarregar</Button>
          </div>
        ) : pending ? (
          <p className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs">
            As alterações são salvas automaticamente, mas só aparecem no site depois de “Publicar alterações”.
          </p>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Seções das configurações" className="md:sticky md:top-4 md:self-start">
          <ul className="flex gap-1 overflow-x-auto pb-1 md:grid md:overflow-visible md:pb-0">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <button type="button" onClick={() => go(s.id)} aria-current={section === s.id ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
                    "aria-[current=page]:bg-surface-3 aria-[current=page]:font-medium aria-[current=page]:text-foreground",
                  )}>
                  <s.icon aria-hidden className="size-4 shrink-0" />
                  <span className="whitespace-nowrap md:whitespace-normal">{s.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="settings-section-title" className="grid min-w-0 content-start gap-3">
          <div className="grid gap-0.5">
            <h2 id="settings-section-title" className="text-base font-semibold">{current.label}</h2>
            <p className="text-sm text-muted-foreground">{current.hint}</p>
          </div>
          {section === "publish" ? (
            <div className="max-w-2xl">
              <PublishCard orgId={props.orgId} prototypeId={props.prototypeId} insightsHref={`${base}/insights`} canPublish={props.permissions.publish}
                view={props.view} beforePublish={saveFirst} />
            </div>
          ) : (
            <div className="max-w-2xl overflow-hidden rounded-xl border border-border bg-surface">
              {section === "business" ? <SitePanel part="business" editor={editor} orgId={props.orgId} prototypeId={props.prototypeId} assets={assets} onAssetAdded={onAssetAdded} /> : null}
              {section === "seo" && pageId ? <SeoPanel editor={editor} pageId={pageId} onPage={setPageId} /> : null}
              {section === "share" ? (
                <SeoIdentityPanel editor={editor} orgId={props.orgId} prototypeId={props.prototypeId} assets={assets} onAssetAdded={onAssetAdded} siteUrl={props.view.url} />
              ) : null}
              {section === "speed" ? <PerformancePanel editor={editor} /> : null}
              {section === "tracking" ? (
                <TrackingPanel orgId={props.orgId} prototypeId={props.prototypeId} integrations={props.integrations} scripts={props.scripts}
                  canIntegrations={props.permissions.integrations} canScripts={props.permissions.scripts} canApprove={props.permissions.approveScripts} />
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
