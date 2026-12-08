import "server-only"

import {
  ASSET_PATH,
  isIntegrationProvider,
  parseSiteDocument,
  parseSiteSettings,
  SCHEMA_VERSION,
  type AssetImage,
  type SiteDocument,
  type SiteSettings,
} from "@leadstudio/site-schema"
import { z } from "zod"
import type { PublishView } from "@/components/prototypes/publish-card"
import type { IntegrationRow, ScriptRow } from "@/components/editor/tracking-panel"
import { serverEnv } from "./env"
import { publicSiteUrl } from "./site-host"
import { suggestSiteSlug } from "./site-slug"
import type { createClient } from "./supabase/server"

/**
 * Dados do site para o editor visual e para a página de configurações: o
 * documento (rascunho), as configurações, imagens enviadas e, quando pedido,
 * pixels, scripts e publicação/domínios.
 */

type Supabase = Awaited<ReturnType<typeof createClient>>

/** Id estável da página no documento (o banco recria as linhas a cada salvamento). */
export function pageDocId(id: string): string {
  return `pg${id.replace(/-/g, "").slice(0, 24)}`
}

export type WorkspaceResult =
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "invalid"; message: string }
  | {
      ok: true
      name: string
      published: boolean
      document: SiteDocument
      settings: SiteSettings
      revision: number
      assets: AssetImage[]
    }

export async function loadSiteWorkspace(supabase: Supabase, orgId: string, id: string): Promise<WorkspaceResult> {
  const { data: proto } = await supabase
    .from("prototypes")
    .select("id, name, theme, globals, business, language, settings, draft_revision, published_version_id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) return { ok: false, reason: "not_found" }

  const [pages, assets] = await Promise.all([
    supabase.from("prototype_pages").select("id, path, title, position, content, seo").eq("prototype_id", id).order("position"),
    supabase.from("prototype_assets").select("id, storage_path, width, height").eq("prototype_id", id).order("created_at", { ascending: false }).limit(200),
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
  if (!parsed.ok) return { ok: false, reason: "invalid", message: `${parsed.issues[0]?.path ?? ""}: ${parsed.issues[0]?.message ?? ""}` }

  return {
    ok: true,
    name: proto.name,
    published: proto.published_version_id !== null,
    document: parsed.document,
    settings: parseSiteSettings(proto.settings),
    revision: proto.draft_revision,
    assets: (assets.data ?? [])
      .filter((a) => ASSET_PATH.test(a.storage_path))
      .map((a) => ({ kind: "asset" as const, assetId: a.id, path: a.storage_path, width: a.width, height: a.height })),
  }
}

/** Pixels (integrações) e scripts do site; scripts só para quem pode gerenciá-los. */
export async function loadTracking(supabase: Supabase, id: string, canScripts: boolean): Promise<{ integrations: IntegrationRow[]; scripts: ScriptRow[] }> {
  const [integrations, scripts] = await Promise.all([
    supabase.from("prototype_integrations").select("provider, config, enabled").eq("prototype_id", id),
    canScripts
      ? supabase
          .from("prototype_scripts")
          .select("id, name, placement, content, allowed_origins, enabled, approved_at, updated_at")
          .eq("prototype_id", id)
          .order("created_at")
      : Promise.resolve({ data: [] as never[] }),
  ])
  return {
    integrations: (integrations.data ?? []).flatMap((i) => {
      const cfg = z.object({ id: z.string() }).safeParse(i.config)
      return cfg.success && isIntegrationProvider(i.provider) ? [{ provider: i.provider, id: cfg.data.id, enabled: i.enabled }] : []
    }),
    scripts: (scripts.data ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      placement: s.placement,
      content: s.content,
      allowedOrigins: s.allowed_origins,
      enabled: s.enabled,
      approvedAt: s.approved_at,
      updatedAt: s.updated_at,
    })),
  }
}

/** Estado de publicação e domínios (cartão de publicação). */
export async function loadPublishView(supabase: Supabase, orgId: string, id: string): Promise<PublishView | null> {
  const [{ data: proto }, domains, live] = await Promise.all([
    supabase
      .from("prototypes")
      .select("name, updated_at, site_slug, published_version_id, published_at, lead:leads(name)")
      .eq("organization_id", orgId)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("prototype_domains")
      .select("id, hostname, status, verification_token, last_error, last_checked_at, verified_at")
      .eq("organization_id", orgId)
      .eq("prototype_id", id)
      .order("created_at"),
    supabase.rpc("prototype_subscription_live", { p_prototype: id }),
  ])
  if (!proto) return null
  const env = serverEnv()
  const rows = domains.data ?? []
  const activeHost = rows.filter((d) => d.status === "active").sort((a, b) => (a.verified_at ?? "").localeCompare(b.verified_at ?? ""))[0]?.hostname ?? null
  const published = proto.published_version_id !== null
  const sample = publicSiteUrl({ slug: "x" })
  return {
    slug: proto.site_slug,
    suggestedSlug: suggestSiteSlug(proto.lead?.name ?? proto.name),
    published,
    publishedAt: proto.published_at,
    url: published ? publicSiteUrl({ slug: proto.site_slug, primaryHost: activeHost }) : null,
    subdomainSuffix: sample ? sample.replace(/^https?:\/\/x/, "") : null,
    // O rascunho mudou depois da publicação (salvar no editor atualiza o protótipo).
    subscriptionLive: live.data === true,
    outdated: published && proto.published_at !== null && new Date(proto.updated_at).getTime() > new Date(proto.published_at).getTime() + 1000,
    domains: rows.map((d) => ({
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
}
