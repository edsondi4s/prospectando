"use client"

import { useId, useRef, useState } from "react"
import {
  LOADER_DEFAULTS,
  LOADER_PRESETS,
  svgToLogo,
  updateTheme,
  type Loader,
} from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Label } from "@leadstudio/ui/label"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { assetUrl } from "@/lib/site-assets"
import { LoaderPreview, SvgLogoView, type LoaderBrand } from "../prototypes/site-loader"
import { themeVars } from "../prototypes/site-preview"
import type { EditorApi } from "./use-editor"

const LABELS: { [K in "indicator" | "logoAnimation" | "exit" | "background"]: Record<Loader[K], string> } = {
  indicator: { spinner: "Anel girando", dots: "Três pontos", bar: "Barra de progresso", counter: "Contador em %", none: "Nenhum" },
  logoAnimation: { draw: "Desenhar e preencher", stagger: "Peças em sequência", pulse: "Pulsar", fade: "Surgir" },
  exit: { fade: "Esmaecer", "slide-up": "Cortina para cima", zoom: "Zoom", split: "Abrir ao meio" },
  background: { background: "Cor de fundo do site", primary: "Cor da marca", text: "Cor do texto (contraste)" },
}

/** Tamanho máximo do arquivo SVG enviado (a conversão ainda limita as formas). */
const MAX_SVG_BYTES = 400_000

/**
 * Tela de carregamento: liga/desliga, modelos prontos, animações e o
 * logotipo em SVG. O SVG é lido no navegador e convertido em formas
 * validadas (svgToLogo); o arquivo em si não é guardado nem enviado.
 */
export function LoaderControls({ editor }: { editor: EditorApi }) {
  const id = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const theme = editor.doc.theme
  const loader: Loader = theme.loader ?? LOADER_DEFAULTS
  const set = (patch: Partial<Loader>) => editor.apply((d) => updateTheme(d, { ...d.theme, loader: { ...(d.theme.loader ?? LOADER_DEFAULTS), ...patch } }))
  const header = editor.doc.globals.header.type === "header" ? editor.doc.globals.header.props : null
  const brand: LoaderBrand = {
    name: header?.brand ?? "",
    ...(header?.logo ? { image: { src: assetUrl(header.logo.path), width: header.logo.width, height: header.logo.height } } : {}),
  }

  const onFile = async (file: File | undefined) => {
    setError(null)
    setNotice(null)
    if (!file) return
    if (file.size > MAX_SVG_BYTES) return setError("Arquivo grande demais (máximo 400 KB).")
    if (!/\.svg$/i.test(file.name) && file.type !== "image/svg+xml") return setError("Envie um arquivo .svg.")
    const text = await file.text()
    // Só análise (não insere no documento): scripts e eventos não executam.
    const parsed = new DOMParser().parseFromString(text, "image/svg+xml")
    if (parsed.getElementsByTagName("parsererror").length > 0) return setError("Não consegui ler esse SVG.")
    const result = svgToLogo(parsed.documentElement)
    if (!result.ok) return setError(result.error)
    set({ logo: result.logo })
    setNotice(result.dropped.length > 0 ? `Logotipo carregado. Ignorados: ${result.dropped.join(", ")}.` : "Logotipo carregado.")
  }

  return (
    <section className="grid gap-3 border-b border-border px-3 py-4 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <h3 className="text-sm font-semibold">Tela de carregamento</h3>
          <p className="text-xs text-muted-foreground">
            Aparece ao abrir o site e sai quando a página (e o vídeo da abertura) está pronta, no máximo em 8 s. Não aparece no editor.
          </p>
        </div>
        <Switch id={`${id}-on`} aria-label="Usar tela de carregamento" checked={loader.enabled} onCheckedChange={(enabled) => set({ enabled })} />
      </div>

      {loader.enabled ? (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Modelos prontos">
            {LOADER_PRESETS.map((p) => {
              const active = (Object.keys(p.value) as (keyof typeof p.value)[]).every((k) => loader[k] === p.value[k])
              return (
                <button key={p.id} type="button" onClick={() => set(p.value)} aria-pressed={active}
                  className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-surface-2")}>
                  {p.label}
                </button>
              )
            })}
          </div>

          <div style={{ ...themeVars(theme.colors), fontFamily: "var(--site-font-body)" }}>
            <LoaderPreview loader={loader} brand={brand} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((k) => (
              <div key={k} className="grid gap-1.5">
                <Label htmlFor={`${id}-${k}`} className="text-xs">
                  {k === "indicator" ? "Indicador" : k === "logoAnimation" ? "Animação do logotipo" : k === "exit" ? "Saída" : "Fundo"}
                </Label>
                <NativeSelect id={`${id}-${k}`} value={loader[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Loader>)}>
                  {Object.entries(LABELS[k]).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </NativeSelect>
              </div>
            ))}
          </div>

          <div className="grid gap-2">
            <span className="text-xs font-medium">Logotipo em SVG</span>
            <div className="flex items-center gap-3">
              <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface-2 p-2" style={{ color: "var(--color-foreground)" }}>
                {loader.logo ? <SvgLogoView logo={loader.logo} className="size-full" /> : <span className="text-[10px] text-muted-foreground">sem SVG</span>}
              </div>
              <div className="grid gap-1">
                <span className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>{loader.logo ? "Trocar SVG" : "Enviar SVG"}</Button>
                  {loader.logo ? <Button size="sm" variant="ghost" onClick={() => { set({ logo: undefined }); setNotice(null) }}>Remover</Button> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {loader.logoAnimation === "draw" || loader.logoAnimation === "stagger"
                    ? "Desenhar e sequência precisam do SVG; sem ele, o logotipo do cabeçalho (ou a inicial) surge com fade."
                    : "Sem SVG, usa o logotipo do cabeçalho ou a inicial do nome."}
                </span>
              </div>
            </div>
            <input ref={fileRef} type="file" accept=".svg,image/svg+xml" className="sr-only" tabIndex={-1} aria-hidden
              onChange={(e) => {
                void onFile(e.target.files?.[0])
                e.target.value = ""
              }} />
            {error ? <Alert tone="danger">{error}</Alert> : null}
            {notice ? <p className="text-xs text-muted-foreground" role="status">{notice}</p> : null}
            <p className="text-xs text-muted-foreground">Textos do SVG precisam estar convertidos em contornos. Degradês viram a cor do texto da tela.</p>
          </div>
        </>
      ) : null}
    </section>
  )
}
