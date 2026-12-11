import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { z } from "zod"
import { SiteEditor } from "@/components/editor/site-editor"
import { catalogEntries, loadCatalog } from "@/lib/catalog"
import { loadSiteWorkspace } from "@/lib/site-workspace"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Editor avançado" }

/**
 * Editor avançado do cliente: o mesmo editor da agência, no próprio site.
 * A permissão (cliente do site + aceite dos riscos) é conferida aqui e de novo
 * em cada gravação no banco. A leitura usa a chave de serviço só depois dessa
 * conferência, porque o cliente não lê as tabelas internas do protótipo.
 */
export default async function ClientAdvancedEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const { data: raw } = await supabase.rpc("client_site", { p_prototype: id })
  const site = z.object({ organizationId: z.string() }).safeParse(raw)
  if (!site.success) notFound()
  const orgId = site.data.organizationId
  const { data: allowed } = await supabase.rpc("client_advanced_editor_ok", { p_org: orgId, p_prototype: id })
  if (!allowed) redirect(`/cliente/${id}?aba=site`)

  const admin = createAdminClient()
  if (!admin) {
    return <Alert tone="warning">O editor avançado não está disponível agora. Tente novamente mais tarde.</Alert>
  }
  const [ws, catalog] = await Promise.all([loadSiteWorkspace(admin, orgId, id), loadCatalog(supabase, id)])
  if (!ws.ok) {
    if (ws.reason === "not_found") notFound()
    return (
      <Alert tone="danger">
        Este site está num formato que o editor não consegue abrir. <Link href={`/cliente/${id}`}>Voltar</Link>
      </Alert>
    )
  }

  return (
    <SiteEditor
      orgId={orgId}
      slug=""
      prototypeId={id}
      name={ws.name}
      document={ws.document}
      settings={ws.settings}
      revision={ws.revision}
      assets={ws.assets}
      catalog={catalogEntries(catalog)}
      catalogHref={`/cliente/${id}?aba=catalogo`}
      backHref={`/cliente/${id}?aba=site`}
      clientPublish
    />
  )
}
