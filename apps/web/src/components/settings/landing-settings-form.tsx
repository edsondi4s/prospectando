"use client"

import { INTEGRATION_CATALOG, INTEGRATION_PROVIDERS, validIntegrationId, type IntegrationProviderId, type ScriptPlacement } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Plus, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { saveLandingSettingsAction } from "@/server/landing-actions"

interface ScriptRow {
  id: string
  name: string
  placement: ScriptPlacement
  content: string
  enabled: boolean
}

export function LandingSettingsForm({
  orgId,
  initial,
}: {
  orgId: string
  initial: { integrations: { provider: IntegrationProviderId; id: string }[]; scripts: ScriptRow[]; analytics: boolean }
}) {
  const [ids, setIds] = React.useState<Record<string, string>>(() => Object.fromEntries(initial.integrations.map((i) => [i.provider, i.id])))
  const [scripts, setScripts] = React.useState<ScriptRow[]>(initial.scripts)
  const [analytics, setAnalytics] = React.useState(initial.analytics)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const updateScript = (id: string, patch: Partial<ScriptRow>) => setScripts((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const next: Record<string, string> = {}
    const integrations = INTEGRATION_PROVIDERS.flatMap((provider) => {
      const value = (ids[provider] ?? "").trim()
      if (!value) return []
      if (!validIntegrationId(provider, value)) next[provider] = `Formato esperado: ${INTEGRATION_CATALOG[provider].example}`
      return [{ provider, id: value }]
    })
    for (const s of scripts) {
      if (!s.name.trim()) next[`name-${s.id}`] = "Informe um nome."
      if (!s.content.trim()) next[`content-${s.id}`] = "O script está vazio."
    }
    setErrors(next)
    if (Object.keys(next).length > 0) {
      toast.error("Corrija os campos destacados.")
      return
    }
    startTransition(async () => {
      const r = await saveLandingSettingsAction({ orgId, integrations, scripts, analytics })
      if (r.ok) {
        toast.success(r.message ?? "Salvo.")
        router.refresh()
      } else toast.error(r.error)
    })
  }

  return (
    <form onSubmit={save} className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Métricas e mapa de calor</CardTitle>
          <CardDescription>Contagem própria de visitas, origens, cliques e mapa de calor da landing, sem cookies e sem guardar o IP.</CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Coletar métricas da landing</span>
            <Switch checked={analytics} onCheckedChange={setAnalytics} aria-label="Coletar métricas da landing" />
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pixels e ferramentas</CardTitle>
          <CardDescription>Informe só o ID. O código oficial de cada ferramenta é montado pelo sistema. Deixe em branco para não usar.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-4 md:grid-cols-2">
          {INTEGRATION_PROVIDERS.map((provider) => {
            const meta = INTEGRATION_CATALOG[provider]
            return (
              <Field key={provider} id={`landing-${provider}`} label={meta.label} description={`${meta.idLabel} · ex.: ${meta.example}`} error={errors[provider]}>
                {(p) => (
                  <Input
                    {...p}
                    value={ids[provider] ?? ""}
                    onChange={(e) => setIds((v) => ({ ...v, [provider]: e.target.value }))}
                    placeholder={meta.example}
                    autoComplete="off"
                    spellCheck={false}
                  />
                )}
              </Field>
            )
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Scripts personalizados</CardTitle>
          <CardDescription>Para ferramentas sem integração pronta, como chat ou widgets. Rodam só na landing (página inicial).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-4">
          <Alert tone="warning" title="Use só código de fontes confiáveis">
            Os scripts rodam no mesmo endereço do painel. Um código malicioso poderia agir em nome de quem estiver logado e abrir a landing.
            Prefira os pixels acima sempre que possível.
          </Alert>
          {scripts.map((s) => (
            <div key={s.id} className="grid gap-3 rounded-lg border border-border p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                <Field id={`name-${s.id}`} label="Nome" error={errors[`name-${s.id}`]}>
                  {(p) => <Input {...p} value={s.name} maxLength={80} onChange={(e) => updateScript(s.id, { name: e.target.value })} />}
                </Field>
                <Field id={`placement-${s.id}`} label="Onde carregar">
                  {(p) => (
                    <NativeSelect {...p} value={s.placement} onChange={(e) => updateScript(s.id, { placement: e.target.value as ScriptPlacement })}>
                      <option value="head">No início da página</option>
                      <option value="body_end">No fim da página</option>
                    </NativeSelect>
                  )}
                </Field>
              </div>
              <Field id={`content-${s.id}`} label="Código" description="Cole só o JavaScript, sem a tag <script>." error={errors[`content-${s.id}`]}>
                {(p) => (
                  <Textarea
                    {...p}
                    value={s.content}
                    rows={6}
                    maxLength={20000}
                    spellCheck={false}
                    className="font-mono text-xs"
                    onChange={(e) => updateScript(s.id, { content: e.target.value })}
                  />
                )}
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-3 text-sm">
                  <Switch checked={s.enabled} onCheckedChange={(v) => updateScript(s.id, { enabled: v })} aria-label={`Ativar ${s.name || "script"}`} />
                  {s.enabled ? "Ativo" : "Desativado"}
                </label>
                <Button type="button" variant="ghost" size="sm" onClick={() => setScripts((list) => list.filter((x) => x.id !== s.id))}>
                  <Trash2 aria-hidden /> Remover
                </Button>
              </div>
            </div>
          ))}
          {scripts.length < 10 ? (
            <Button
              type="button"
              variant="secondary"
              className="w-fit"
              onClick={() => setScripts((list) => [...list, { id: crypto.randomUUID(), name: "", placement: "body_end", content: "", enabled: false }])}
            >
              <Plus aria-hidden /> Adicionar script
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar configurações"}
        </Button>
      </div>
    </form>
  )
}
