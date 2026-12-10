import { sectionSource } from "@leadstudio/site-schema"
import { PageHeader } from "@leadstudio/ui/page-header"
import { ArrowLeft } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { CatalogManager } from "@/components/catalog/catalog-manager"
import { requireOrg } from "@/lib/auth"
import { loadCatalog } from "@/lib/catalog"
import { loadSiteWorkspace } from "@/lib/site-workspace"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Catálogo do site" }

/** Cadastro dos produtos e serviços do site (formulário). O visual da seção fica no editor. */
export default async function CatalogPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const ctx = await requireOrg(slug, "prototypes.edit")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const [ws, items] = await Promise.all([loadSiteWorkspace(supabase, ctx.org.id, id), loadCatalog(supabase, id)])
  if (!ws.ok && ws.reason === "not_found") notFound()
  const base = `/o/${ctx.org.slug}/prototypes/${id}`
  const hasSection = ws.ok && ws.document.pages.some((p) => (p.root.children ?? []).some((n) => sectionSource(n)?.kind === "catalog"))
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> {ws.ok ? ws.name : "Protótipo"}
      </Link>
      <PageHeader
        title="Catálogo de produtos e serviços"
        description="Cadastre o que o negócio vende. Cada item ganha uma página no site e um botão que abre o WhatsApp com o nome e o preço."
      />
      <CatalogManager orgId={ctx.org.id} prototypeId={id} items={items} hasSection={hasSection} />
    </div>
  )
}
