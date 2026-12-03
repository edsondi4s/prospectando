import {
  ASSET_PATH,
  isIntegrationProvider,
  parseSiteDocument,
  parseSiteSettings,
  SCHEMA_VERSION,
  type AssetImage,
} from "@leadstudio/site-schema"
import { can } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { SiteEditor } from "@/components/editor/site-editor"
import type { IntegrationRow, ScriptRow } from "@/components/editor/tracking-panel"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Editor do site" }

/** Id estável da página no documento (o banco recria as linhas a cada salvamento). */
function pageDocId(id: string): string {
  return `pg${id.replace(/-/g, "").slice(0, 24)}`
}

export default async function EditPrototypePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const ctx = await requireOrg(slug, "prototypes.edit")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const canScripts = can(ctx.role, "scripts.manage")

  const { data: proto } = await supabase
    .from("prototypes")
    .select("id, name, theme, globals, business, language, settings, draft_revision")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) notFound()

  const [pages, assets, integrations, scripts] = await Promise.all([
    supabase.from("prototype_pages").select("id, path, title, position, content, seo").eq("prototype_id", id).order("position"),
    supabase.from("prototype_assets").select("id, storage_path, width, height").eq("prototype_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("prototype_integrations").select("provider, config, enabled").eq("prototype_id", id),
    canScripts
      ? supabase
          .from("prototype_scripts")
          .select("id, name, placement, content, allowed_origins, enabled, approved_at, updated_at")
          .eq("prototype_id", id)
          .order("created_at")
      : Promise.resolve({ data: [] as never[] }),
  ])

  const globals = z.object({ header: z.unknown(), footer: z.unknown() }).safeParse(proto.globals)
  const parsed = parseSiteDocument({
    schemaVersion: SCHEMA_VERSION,
    language: proto.language,
    business: proto.business,
    theme: proto.theme,
    globals: globals.success ? globals.data : {},
    pages: (pages.data ?? []).map((p) => ({ id: pageDocId(p.id), path: p.path, title: p.title, seo: p.seo, root: p.content })),
  })

  const base = `/o/${ctx.org.slug}/prototypes/${id}`
  if (!parsed.ok) {
    return (
      <div className="grid gap-4">
        <h1 className="text-xl font-semibold">Editor do site</h1>
        <Alert tone="danger">
          Este site está num formato que o editor não consegue abrir ({parsed.issues[0]?.path}: {parsed.issues[0]?.message}).{" "}
          <Link href={base}>Voltar ao protótipo</Link>
        </Alert>
      </div>
    )
  }

  const assetList: AssetImage[] = (assets.data ?? [])
    .filter((a) => ASSET_PATH.test(a.storage_path))
    .map((a) => ({ kind: "asset", assetId: a.id, path: a.storage_path, width: a.width, height: a.height }))

  const integrationRows: IntegrationRow[] = (integrations.data ?? []).flatMap((i) => {
    const cfg = z.object({ id: z.string() }).safeParse(i.config)
    return cfg.success && isIntegrationProvider(i.provider) ? [{ provider: i.provider, id: cfg.data.id, enabled: i.enabled }] : []
  })

  const scriptRows: ScriptRow[] = (scripts.data ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    placement: s.placement,
    content: s.content,
    allowedOrigins: s.allowed_origins,
    enabled: s.enabled,
    approvedAt: s.approved_at,
    updatedAt: s.updated_at,
  }))

  return (
    <SiteEditor
      orgId={ctx.org.id}
      slug={ctx.org.slug}
      prototypeId={id}
      name={proto.name}
      document={parsed.document}
      settings={parseSiteSettings(proto.settings)}
      revision={proto.draft_revision}
      assets={assetList}
      integrations={integrationRows}
      scripts={scriptRows}
      permissions={{
        integrations: can(ctx.role, "integrations.site"),
        scripts: canScripts,
        approveScripts: can(ctx.role, "scripts.approve"),
      }}
    />
  )
}
