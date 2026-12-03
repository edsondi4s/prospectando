"use client"

import {
  addPage,
  auditSiteDocument,
  autoFixSeo,
  pagePathSchema,
  removePage,
  suggestDescription,
  suggestTitle,
  updatePage,
  type SiteSettings,
} from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Plus, Sparkles, Trash2, Wand2 } from "lucide-react"
import { useState } from "react"
import type { EditorApi } from "./use-editor"

function Group({ title, children, description, aside }: { title: string; children: React.ReactNode; description?: string; aside?: React.ReactNode }) {
  return (
    <section className="grid gap-3 border-b border-border px-3 py-4 last:border-b-0">
      <div className="flex items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h3 className="text-sm font-semibold">{title}</h3>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Count({ n, min, max }: { n: number; min: number; max: number }) {
  return <span className={n < min || n > max ? "text-warning" : "text-muted-foreground"}>{n} ({min}–{max})</span>
}

function slugify(title: string): string {
  return `/${title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}`
}

/** Páginas do site e SEO de cada uma, com análise e correção automática. */
export function SeoPanel({ editor, pageId, onPage }: { editor: EditorApi; pageId: string; onPage: (id: string) => void }) {
  const doc = editor.doc
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]
  const audit = auditSiteDocument(doc)
  const [newTitle, setNewTitle] = useState("")
  const seoSettings = editor.settings.seo ?? {}
  const setSeo = (patch: NonNullable<SiteSettings["seo"]>, key?: string) => {
    const next = { ...seoSettings, ...patch }
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === "") Reflect.deleteProperty(next, k)
    editor.apply((d, s) => ({ doc: d, settings: { ...s, seo: next } }), key)
  }
  if (!page) return null
  const pageIssues = audit.issues.filter((i) => !i.page || i.page === page.path)
  const newPath = newTitle.trim() ? slugify(newTitle) : ""
  const pathTaken = doc.pages.some((p) => p.path === newPath)

  return (
    <div>
      <Group title="Análise de SEO" description="Regras verificadas no conteúdo: títulos, descrições, H1 único, texto alternativo, hierarquia e contraste."
        aside={<Badge tone={audit.score >= 90 ? "success" : audit.score >= 70 ? "warning" : "danger"}>{audit.score}/100</Badge>}>
        {audit.issues.length === 0 ? (
          <p className="text-sm text-success">Nenhum problema encontrado.</p>
        ) : (
          <ul className="grid max-h-56 gap-1.5 overflow-y-auto text-xs">
            {audit.issues.map((i, k) => (
              <li key={k} className="flex gap-2">
                <Badge tone={i.severity === "error" ? "danger" : "warning"}>{i.severity === "error" ? "erro" : "aviso"}</Badge>
                <span>{i.page ? <span className="text-muted-foreground">{i.page} · </span> : null}{i.message}</span>
              </li>
            ))}
          </ul>
        )}
        <Button variant="secondary" size="sm" className="w-fit"
          onClick={() => {
            let fixes: string[] = []
            editor.apply((d) => {
              const res = autoFixSeo(d)
              fixes = res.fixes.map((f) => `${f.page ?? ""} ${f.message}`.trim())
              return res.doc
            })
            if (fixes.length > 0) toast.success(`${String(fixes.length)} correção(ões) aplicada(s).`, { description: fixes.slice(0, 4).join(" · ") })
            else toast.info("Nada para corrigir automaticamente. Os avisos restantes pedem revisão do texto ou das cores.")
          }}>
          <Wand2 /> Corrigir automaticamente
        </Button>
      </Group>

      <Group title="Páginas">
        <ul className="grid gap-1">
          {doc.pages.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => onPage(p.id)} aria-current={p.id === page.id ? "page" : undefined}
                className="min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-sm hover:bg-surface-2 aria-[current=page]:bg-surface-3 aria-[current=page]:font-medium">
                {p.title} <span className="text-muted-foreground">{p.path}</span>
              </button>
              {p.path !== "/" ? (
                <Button size="icon-sm" variant="danger-ghost" aria-label={`Excluir página ${p.title}`}
                  onClick={() => {
                    if (editor.apply((d) => removePage(d, p.id)) && p.id === page.id) onPage(doc.pages[0]?.id ?? "")
                  }}><Trash2 /></Button>
              ) : null}
            </li>
          ))}
        </ul>
        {doc.pages.length < 12 ? (
          <form className="grid gap-1.5" onSubmit={(e) => {
            e.preventDefault()
            if (!newTitle.trim() || pathTaken || !pagePathSchema.safeParse(newPath).success) return
            let created = ""
            if (editor.apply((d) => {
              const res = addPage(d, { title: newTitle.trim(), path: newPath })
              created = res.pageId
              return res.doc
            })) {
              setNewTitle("")
              onPage(created)
            }
          }}>
            <Label htmlFor="new-page" className="text-xs">Nova página</Label>
            <div className="flex gap-2">
              <Input id="new-page" placeholder="Ex.: Cardápio" maxLength={60} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              <Button type="submit" size="icon" variant="secondary" aria-label="Adicionar página" disabled={!newTitle.trim() || pathTaken || newPath === "/"}><Plus /></Button>
            </div>
            {newPath ? <p className="text-xs text-muted-foreground">Endereço: {newPath}{pathTaken ? " (já existe)" : ""}</p> : null}
          </form>
        ) : null}
      </Group>

      <Group title={`SEO da página “${page.title}”`} description={pageIssues.length > 0 ? `${String(pageIssues.length)} ponto(s) a revisar nesta página.` : undefined}>
        <div className="grid gap-1.5">
          <Label htmlFor="page-title" className="text-xs">Nome da página (menu)</Label>
          <Input id="page-title" key={`t-${page.id}`} defaultValue={page.title} maxLength={120}
            onChange={(e) => e.target.value.trim() && editor.apply((d) => updatePage(d, page.id, { title: e.target.value }), `page:${page.id}:title`)} />
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <Label htmlFor="seo-title">Título no Google</Label>
            <Count n={page.seo.title.length} min={10} max={60} />
          </div>
          <Input id="seo-title" value={page.seo.title} maxLength={70}
            onChange={(e) => editor.apply((d) => updatePage(d, page.id, { seo: { ...page.seo, title: e.target.value } }), `page:${page.id}:seo-title`)} />
          <Button type="button" variant="link" size="sm" className="w-fit text-xs"
            onClick={() => editor.apply((d) => updatePage(d, page.id, { seo: { ...page.seo, title: suggestTitle(d, page) } }))}>
            <Sparkles /> Sugerir a partir dos dados do negócio
          </Button>
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <Label htmlFor="seo-desc">Descrição no Google</Label>
            <Count n={page.seo.description.length} min={50} max={160} />
          </div>
          <Textarea id="seo-desc" rows={3} value={page.seo.description} maxLength={200}
            onChange={(e) => editor.apply((d) => updatePage(d, page.id, { seo: { ...page.seo, description: e.target.value } }), `page:${page.id}:seo-desc`)} />
          <Button type="button" variant="link" size="sm" className="w-fit text-xs"
            onClick={() => editor.apply((d) => updatePage(d, page.id, { seo: { ...page.seo, description: suggestDescription(d, page) } }))}>
            <Sparkles /> Sugerir a partir do texto da página
          </Button>
        </div>
        <div className="rounded-lg border border-border p-3 text-sm" aria-label="Prévia no Google">
          <p className="truncate text-xs text-muted-foreground">{doc.business.name} › {page.path === "/" ? "" : page.path.slice(1)}</p>
          <p className="truncate text-base text-[#1a0dab] dark:text-[#8ab4f8]">{page.seo.title || page.title}</p>
          <p className="line-clamp-2 text-xs text-muted-foreground">{page.seo.description || "Sem descrição: o Google escolherá um trecho da página."}</p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="seo-noindex" className="font-normal">Não indexar esta página</Label>
          <Switch id="seo-noindex" checked={Boolean(page.seo.noindex)}
            onCheckedChange={(v) => editor.apply((d) => updatePage(d, page.id, { seo: { ...page.seo, ...(v ? { noindex: true } : { noindex: undefined }) } }))} />
        </div>
      </Group>

      <Group title="SEO do site" description="Aplicado no site publicado.">
        <div className="grid gap-1.5">
          <Label htmlFor="site-name" className="text-xs">Nome do site</Label>
          <Input id="site-name" defaultValue={seoSettings.siteName ?? ""} maxLength={120} placeholder={doc.business.name}
            onChange={(e) => setSeo({ siteName: e.target.value.trim() || undefined }, "seo:siteName")} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="og-image" className="text-xs">Imagem de compartilhamento (URL https)</Label>
          <Input id="og-image" defaultValue={seoSettings.ogImage ?? ""} maxLength={2000} placeholder="https://…"
            onChange={(e) => {
              const v = e.target.value.trim()
              if (!v || /^https:\/\/\S+$/.test(v)) setSeo({ ogImage: v || undefined }, "seo:og")
            }} />
          <p className="text-xs text-muted-foreground">Aparece ao compartilhar o link no WhatsApp e redes sociais. Ideal 1200×630.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="gsc" className="text-xs">Verificação do Google Search Console</Label>
          <Input id="gsc" defaultValue={seoSettings.googleVerification ?? ""} maxLength={100} placeholder="código da meta tag google-site-verification"
            onChange={(e) => {
              const v = e.target.value.trim()
              if (!v || /^[A-Za-z0-9_-]{10,100}$/.test(v)) setSeo({ googleVerification: v || undefined }, "seo:gsc")
            }} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <Label htmlFor="ld" className="font-normal">Dados estruturados (negócio local)</Label>
            <p className="text-xs text-muted-foreground">JSON-LD com nome, telefone e endereço reais. Ajuda no Google Maps e na busca local.</p>
          </div>
          <Switch id="ld" checked={seoSettings.structuredData !== false} onCheckedChange={(v) => setSeo({ structuredData: v })} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="site-noindex" className="font-normal">Não indexar o site inteiro</Label>
          <Switch id="site-noindex" checked={Boolean(seoSettings.noindex)} onCheckedChange={(v) => setSeo({ noindex: v || undefined })} />
        </div>
      </Group>
    </div>
  )
}
