"use client"

import {
  customScriptInputSchema,
  INTEGRATION_CATALOG,
  INTEGRATION_PROVIDERS,
  SCRIPT_MAX_BYTES,
  undeclaredOrigins,
  validIntegrationId,
  type IntegrationProviderId,
  type ScriptPlacement,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Input, Textarea } from "@leadstudio/ui/input"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { Code2, Plus, ShieldCheck } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { deleteScriptAction, saveScriptAction, setIntegrationAction, setScriptEnabledAction } from "@/server/editor-actions"

export interface IntegrationRow {
  provider: IntegrationProviderId
  id: string
  enabled: boolean
}

export interface ScriptRow {
  id: string
  name: string
  placement: ScriptPlacement
  content: string
  allowedOrigins: string[]
  enabled: boolean
  approvedAt: string | null
  updatedAt: string
}

function Group({ title, children, description }: { title: string; children: React.ReactNode; description?: React.ReactNode }) {
  return (
    <section className="grid gap-3 border-b border-border px-3 py-4 last:border-b-0">
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <div className="text-xs text-muted-foreground">{description}</div> : null}
      </div>
      {children}
    </section>
  )
}

function IntegrationField({ orgId, prototypeId, provider, current, canEdit }: { orgId: string; prototypeId: string; provider: IntegrationProviderId; current: IntegrationRow | undefined; canEdit: boolean }) {
  const info = INTEGRATION_CATALOG[provider]
  const [value, setValue] = useState(current?.id ?? "")
  const [pending, start] = useTransition()
  const router = useRouter()
  const trimmed = value.trim()
  const valid = !trimmed || validIntegrationId(provider, trimmed)
  const changed = trimmed !== (current?.id ?? "")
  const save = (id: string | null) =>
    start(async () => {
      const res = await setIntegrationAction({ orgId, prototypeId, provider, id })
      if (res.ok) {
        toast.success(res.message ?? "Salvo.")
        router.refresh()
      } else toast.error(res.error)
    })
  return (
    <div className="grid gap-1.5 rounded-lg border border-border p-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`int-${provider}`} className="text-sm">{info.label}</Label>
        {current ? <Badge tone="success">configurado</Badge> : null}
      </div>
      <p className="text-xs text-muted-foreground">{info.description}</p>
      <div className="flex gap-2">
        <Input id={`int-${provider}`} placeholder={info.example} value={value} disabled={!canEdit || pending} maxLength={40}
          aria-invalid={!valid || undefined} aria-describedby={`int-${provider}-hint`} className="font-mono text-xs"
          onChange={(e) => setValue(e.target.value)} />
        {canEdit ? (
          <Button size="sm" variant="secondary" disabled={pending || !valid || !changed} onClick={() => save(trimmed || null)}>
            {trimmed || !current ? "Salvar" : "Remover"}
          </Button>
        ) : null}
      </div>
      <p id={`int-${provider}-hint`} className={valid ? "text-xs text-muted-foreground" : "text-xs text-danger-text"}>
        {valid ? `${info.idLabel}, ex.: ${info.example}` : `Formato inválido. Exemplo: ${info.example}`}
      </p>
    </div>
  )
}

export function TrackingPanel({
  orgId,
  prototypeId,
  integrations,
  scripts,
  canIntegrations,
  canScripts,
  canApprove,
  audience = "team",
}: {
  orgId: string
  prototypeId: string
  integrations: IntegrationRow[]
  scripts: ScriptRow[]
  canIntegrations: boolean
  canScripts: boolean
  canApprove: boolean
  /** "client": o próprio dono do site ativa os scripts (textos ajustados). */
  audience?: "team" | "client"
}) {
  const [editing, setEditing] = useState<ScriptRow | "new" | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const byProvider = new Map(integrations.map((i) => [i.provider, i]))

  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string | undefined }>) =>
    start(async () => {
      const res = await fn()
      if (res.ok) {
        toast.success(res.message ?? "Feito.")
        router.refresh()
      } else toast.error(res.error ?? "Não foi possível concluir.")
    })

  return (
    <div>
      <Alert tone="info" className="mx-3 mt-3">
        Pixels e scripts só rodam no site publicado, em domínio separado do painel. Eles nunca são executados aqui no editor, na pré-visualização ou no link compartilhado.
      </Alert>
      <Group title="Pixels e análise" description="Informe só o ID; o código oficial de cada ferramenta é gerado pela plataforma.">
        {INTEGRATION_PROVIDERS.map((p) => (
          <IntegrationField key={p} orgId={orgId} prototypeId={prototypeId} provider={p} current={byProvider.get(p)} canEdit={canIntegrations} />
        ))}
      </Group>

      {canScripts ? (
        <Group title="Scripts personalizados"
          description={audience === "client"
            ? <>Para ferramentas sem integração pronta (chat, widgets). Todo script nasce <strong>desativado</strong>: confira o código e clique em Ativar. Qualquer alteração desativa o script de novo.</>
            : <>Para ferramentas sem integração pronta (chat, widgets). Todo script nasce <strong>desativado</strong> e só um administrador ativa; qualquer alteração exige nova aprovação.</>}>
          {scripts.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum script.</p> : null}
          <ul className="grid gap-2">
            {scripts.map((s) => (
              <li key={s.id} className="grid gap-2 rounded-lg border border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium"><Code2 aria-hidden className="size-4 shrink-0" /> <span className="truncate">{s.name}</span></span>
                  <Badge tone={s.enabled ? "success" : "warning"}>{s.enabled ? "ativo" : audience === "client" ? "desativado" : "aguardando aprovação"}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {s.placement === "head" ? "No <head>" : "No fim do <body>"} · {s.content.length.toLocaleString("pt-BR")} caracteres · {s.allowedOrigins.length} origem(ns)
                </p>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Editar</Button>
                  {canApprove ? (
                    <Button size="sm" variant={s.enabled ? "ghost" : "secondary"} disabled={pending}
                      onClick={() => run(() => setScriptEnabledAction({ orgId, prototypeId, scriptId: s.id, enabled: !s.enabled }))}>
                      <ShieldCheck /> {s.enabled ? "Desativar" : audience === "client" ? "Ativar" : "Aprovar e ativar"}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="danger-ghost" disabled={pending}
                    onClick={() => run(() => deleteScriptAction({ orgId, prototypeId, scriptId: s.id }))}>Excluir</Button>
                </div>
              </li>
            ))}
          </ul>
          {scripts.length < 20 ? <Button variant="secondary" size="sm" className="w-fit" onClick={() => setEditing("new")}><Plus /> Novo script</Button> : null}
        </Group>
      ) : (
        <Group title="Scripts personalizados" description="Somente administradores e desenvolvedores gerenciam scripts." >{null}</Group>
      )}

      {editing ? (
        <ScriptDialog audience={audience} orgId={orgId} prototypeId={prototypeId} script={editing === "new" ? null : editing}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh() }} />
      ) : null}
    </div>
  )
}

function ScriptDialog({ audience, orgId, prototypeId, script, onClose, onSaved }: { audience: "team" | "client"; orgId: string; prototypeId: string; script: ScriptRow | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(script?.name ?? "")
  const [placement, setPlacement] = useState<ScriptPlacement>(script?.placement ?? "body_end")
  const [content, setContent] = useState(script?.content ?? "")
  const [origins, setOrigins] = useState((script?.allowedOrigins ?? []).join("\n"))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, start] = useTransition()
  const originList = origins.split("\n").map((o) => o.trim()).filter(Boolean)
  const missing = undeclaredOrigins(content, originList)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const values = { name, placement, content, allowedOrigins: originList }
    const parsed = customScriptInputSchema.safeParse(values)
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message
      setErrors(next)
      return
    }
    setErrors({})
    start(async () => {
      const res = await saveScriptAction({ orgId, prototypeId, scriptId: script?.id ?? null, values: parsed.data })
      if (res.ok) {
        toast.success(res.message ?? "Script salvo.")
        onSaved()
      } else {
        setErrors(res.fieldErrors ?? {})
        toast.error(res.error)
      }
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{script ? "Editar script" : "Novo script"}</DialogTitle>
            <DialogDescription>
              {audience === "client"
                ? `Salvar ${script?.enabled ? "desativa o script" : "deixa o script desativado"} até você clicar em Ativar. A ação fica registrada.`
                : `Salvar ${script?.enabled ? "desativa o script até nova aprovação" : "deixa o script desativado até um administrador aprovar"}. A ação fica registrada na auditoria.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <div className="grid gap-1.5">
              <Label htmlFor="sc-name">Nome</Label>
              <Input id="sc-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name) || undefined} />
              {errors.name ? <p role="alert" className="text-xs text-danger-text">{errors.name}</p> : null}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sc-place">Posição</Label>
              <NativeSelect id="sc-place" value={placement} onChange={(e) => setPlacement(e.target.value as ScriptPlacement)}>
                <option value="head">No &lt;head&gt;</option>
                <option value="body_end">No fim do &lt;body&gt;</option>
              </NativeSelect>
            </div>
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between text-sm">
              <Label htmlFor="sc-content">Código JavaScript</Label>
              <span className="text-xs text-muted-foreground">{content.length.toLocaleString("pt-BR")}/{SCRIPT_MAX_BYTES.toLocaleString("pt-BR")}</span>
            </div>
            <Textarea id="sc-content" rows={10} value={content} spellCheck={false} className="font-mono text-xs" onChange={(e) => setContent(e.target.value)}
              aria-invalid={Boolean(errors.content) || undefined} placeholder="// sem a tag <script>; o código é inserido pela plataforma" />
            {errors.content ? <p role="alert" className="text-xs text-danger-text">{errors.content}</p> : null}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sc-origins">Origens externas permitidas (uma por linha)</Label>
            <Textarea id="sc-origins" rows={3} value={origins} spellCheck={false} className="font-mono text-xs" placeholder="https://widget.exemplo.com"
              onChange={(e) => setOrigins(e.target.value)} aria-invalid={Boolean(errors.allowedOrigins) || undefined} />
            <p className={errors.allowedOrigins ? "text-xs text-danger-text" : "text-xs text-muted-foreground"}>
              {errors.allowedOrigins ?? "Só https e sem caminho. No site publicado, o script só consegue carregar recursos dessas origens."}
            </p>
            {missing.length > 0 ? (
              <Alert tone="warning">O código cita origens não declaradas: {missing.join(", ")}. Elas serão bloqueadas no site publicado.</Alert>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={pending}>Salvar script</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
