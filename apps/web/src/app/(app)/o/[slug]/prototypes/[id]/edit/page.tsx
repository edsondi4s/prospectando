import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SiteEditor } from "@/components/editor/site-editor"
import { requireOrg } from "@/lib/auth"
import { catalogEntries, loadCatalog } from "@/lib/catalog"
import { loadSiteWorkspace } from "@/lib/site-workspace"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Editor do site" }

/** Editor visual: seções, conteúdo, tema e logotipo. Configurações do site publicado ficam em ../settings. */
export default async function EditPrototypePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const ctx = await requireOrg(slug, "prototypes.edit")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const [ws, catalog] = await Promise.all([loadSiteWorkspace(supabase, ctx.org.id, id), loadCatalog(supabase, id)])
  const base = `/o/${ctx.org.slug}/prototypes/${id}`
  if (!ws.ok) {
    if (ws.reason === "not_found") notFound()
    return (
      <div className="grid gap-4">
        <h1 className="text-xl font-semibold">Editor do site</h1>
        <Alert tone="danger">
          Este site está num formato que o editor não consegue abrir ({ws.message}). <Link href={base}>Voltar ao protótipo</Link>
        </Alert>
      </div>
    )
  }

  return (
    <SiteEditor
      orgId={ctx.org.id}
      slug={ctx.org.slug}
      prototypeId={id}
      name={ws.name}
      document={ws.document}
      settings={ws.settings}
      revision={ws.revision}
      assets={ws.assets}
      catalog={catalogEntries(catalog)}
      catalogHref={`${base}/catalog`}
      settingsHref={ws.published ? `${base}/settings` : undefined}
    />
  )
}
