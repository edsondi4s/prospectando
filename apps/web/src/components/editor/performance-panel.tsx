"use client"

import { analyzePerformance, optimizePerformance, type SiteSettings } from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Label } from "@leadstudio/ui/label"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Gauge } from "lucide-react"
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

const BUILT_IN = [
  "Imagens abaixo da dobra carregam sob demanda; só a da abertura tem prioridade.",
  "Imagens do banco de fotos em vários tamanhos (o celular baixa a menor).",
  "Imagens enviadas reduzidas para até 2000 px e convertidas para WebP no envio.",
  "Fontes auto-hospedadas, sem servidores externos.",
  "Vídeo da abertura só em telas grandes e sem economia de dados.",
  "Sem bibliotecas de terceiros no site; CSS gerado só com o que é usado.",
]

export function PerformancePanel({ editor }: { editor: EditorApi }) {
  const result = analyzePerformance(editor.doc, editor.settings)
  const perf = editor.settings.performance ?? {}
  const setPerf = (patch: NonNullable<SiteSettings["performance"]>) =>
    editor.apply((d, s) => ({ doc: d, settings: { ...s, performance: { ...(s.performance ?? {}), ...patch } } }))
  const stats = result.stats

  return (
    <div>
      <Group title="Análise de velocidade" description="Verifica o que pesa no carregamento: imagem principal (LCP), imagens, vídeo, animações e tamanho das páginas."
        aside={<Badge tone={result.score >= 90 ? "success" : result.score >= 70 ? "warning" : "danger"}>{result.score}/100</Badge>}>
        <dl className="grid grid-cols-2 gap-2 text-xs">
          {[
            ["Páginas", stats.pages],
            ["Elementos", stats.nodes],
            ["Imagens", stats.images],
            ["Enviadas", stats.uploadedImages],
            ["Animações", stats.animations],
            ["Vídeo na abertura", stats.heroVideo ? "sim" : "não"],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded-md bg-surface-2 px-2.5 py-1.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {result.issues.length === 0 ? (
          <p className="text-sm text-success">Nada a otimizar.</p>
        ) : (
          <ul className="grid gap-1.5 text-xs">
            {result.issues.map((i, k) => (
              <li key={k} className="flex gap-2">
                <Badge tone={i.severity === "error" ? "danger" : i.severity === "warning" ? "warning" : "neutral"}>{i.severity === "info" ? "info" : "aviso"}</Badge>
                <span>{i.page ? <span className="text-muted-foreground">{i.page} · </span> : null}{i.message}</span>
              </li>
            ))}
          </ul>
        )}
        <Button variant="secondary" size="sm" className="w-fit"
          onClick={() => {
            let changes: string[] = []
            editor.apply((d, s) => {
              const res = optimizePerformance(d, s)
              changes = res.changes
              return { doc: res.doc, settings: res.settings }
            })
            if (changes.length > 0) toast.success("Otimizações aplicadas.", { description: changes.join(" ") })
            else toast.info("O site já está otimizado nos pontos que dá para ajustar automaticamente.")
          }}>
          <Gauge /> Otimizar automaticamente
        </Button>
      </Group>

      <Group title="Ajustes de velocidade" description="Valem para o site publicado e para o link compartilhado.">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <Label htmlFor="motion" className="font-normal">Desligar animações de entrada</Label>
            <p className="text-xs text-muted-foreground">Conteúdo aparece direto; melhora a resposta em celulares simples.</p>
          </div>
          <Switch id="motion" checked={Boolean(perf.reduceMotion)} onCheckedChange={(v) => setPerf({ reduceMotion: v })} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <Label htmlFor="video" className="font-normal">Trocar vídeo da abertura pela foto</Label>
            <p className="text-xs text-muted-foreground">Economiza dados; a foto já é exibida enquanto o vídeo carrega.</p>
          </div>
          <Switch id="video" checked={Boolean(perf.disableHeroVideo)} onCheckedChange={(v) => setPerf({ disableHeroVideo: v })} />
        </div>
      </Group>

      <Group title="Já incluído em todo site">
        <ul className="grid list-disc gap-1 pl-4 text-xs text-muted-foreground">
          {BUILT_IN.map((b) => <li key={b}>{b}</li>)}
        </ul>
      </Group>
    </div>
  )
}
