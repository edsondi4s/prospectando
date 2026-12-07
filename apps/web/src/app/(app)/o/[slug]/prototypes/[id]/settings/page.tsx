import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { buttonVariants } from "@leadstudio/ui/button"
import { ArrowLeft, Rocket } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SiteSettingsShell } from "@/components/editor/site-settings-shell"
import { requireOrg } from "@/lib/auth"
import { loadPublishView, loadSiteWorkspace, loadTracking } from "@/lib/site-workspace"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Configurações do site" }

/**
 * Configurações do site publicado: publicação e domínio, negócio, páginas e
 * SEO (favicon, descrição, imagem social), velocidade, pixels e scripts.
 * Só existe depois da primeira publicação.
 */
export default async function SiteSettingsPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const ctx = await requireOrg(slug, "prototypes.edit")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const canScripts = can(ctx.role, "scripts.manage")
  const base = `/o/${ctx.org.slug}/prototypes/${id}`

  const [ws, view, tracking] = await Promise.all([
    loadSiteWorkspace(supabase, ctx.org.id, id),
    loadPublishView(supabase, ctx.org.id, id),
    loadTracking(supabase, id, canScripts),
  ])
  if (!ws.ok && ws.reason === "not_found") notFound()
  if (!view) notFound()

  if (!ws.ok || !view.published) {
    return (
      <div className="mx-auto grid max-w-xl gap-4 py-8">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> Protótipo
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Configurações do site</h1>
        {!ws.ok ? (
          <Alert tone="danger">Este site está num formato que não conseguimos abrir ({ws.message}).</Alert>
        ) : (
          <>
            <Alert tone="info">
              As configurações (domínio próprio, páginas e SEO, ícone, imagem de compartilhamento, velocidade, pixels e scripts) ficam disponíveis depois que o site é
              publicado.
            </Alert>
            <Link href={base} className={buttonVariants({ className: "w-fit" })}>
              <Rocket aria-hidden /> Ir para a publicação
            </Link>
          </>
        )}
      </div>
    )
  }

  return (
    <SiteSettingsShell
      orgId={ctx.org.id}
      slug={ctx.org.slug}
      prototypeId={id}
      name={ws.name}
      document={ws.document}
      settings={ws.settings}
      revision={ws.revision}
      assets={ws.assets}
      view={view}
      integrations={tracking.integrations}
      scripts={tracking.scripts}
      permissions={{
        publish: can(ctx.role, "prototypes.publish"),
        integrations: can(ctx.role, "integrations.site"),
        scripts: canScripts,
        approveScripts: can(ctx.role, "scripts.approve"),
      }}
    />
  )
}
