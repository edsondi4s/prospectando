"use client"

import { STOCK_PROVIDER_LABEL, type StockProvider } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Input } from "@leadstudio/ui/input"
import { Spinner } from "@leadstudio/ui/spinner"
import { Search } from "lucide-react"
import { useState, useTransition } from "react"
import type { ActionResult } from "@/lib/action"
import type { StockChoice, StockHit } from "@/lib/stock-types"

type SearchFn = (input: { orgId: string; query: string; provider?: StockProvider }) => Promise<ActionResult<{ provider: string; providers: StockChoice[]; hits: StockHit[] }>>

/**
 * Busca nos bancos licenciados configurados no servidor, com escolha do banco
 * quando há mais de um. A escolha final é feita no servidor (`onPick`), que
 * monta a mídia do documento a partir do id.
 */
export function StockSearch({ orgId, kind, initialQuery = "", search, onPick, placeholder }: {
  orgId: string
  kind: "photo" | "video"
  initialQuery?: string
  search: SearchFn
  onPick: (hit: StockHit) => Promise<string | null>
  placeholder: string
}) {
  const [query, setQuery] = useState(initialQuery.slice(0, 80))
  const [provider, setProvider] = useState<StockProvider | undefined>()
  const [providers, setProviders] = useState<StockChoice[]>([])
  const [results, setResults] = useState<StockHit[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [searching, startSearch] = useTransition()

  const run = (p: StockProvider | undefined) => {
    setError(null)
    startSearch(async () => {
      const res = await search({ orgId, query, ...(p ? { provider: p } : {}) })
      if (res.ok) {
        setResults(res.data.hits)
        setProviders(res.data.providers)
        setProvider(res.data.provider as StockProvider)
      } else {
        setResults(null)
        setError(res.error)
      }
    })
  }

  async function choose(hit: StockHit) {
    setError(null)
    setPicking(`${hit.provider}:${hit.id}`)
    const err = await onPick(hit)
    setPicking(null)
    if (err) setError(err)
  }

  const label = provider ? STOCK_PROVIDER_LABEL[provider] : null
  const noun = kind === "photo" ? "Foto" : "Vídeo"
  return (
    <div className="grid gap-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(provider)
        }}
        className="flex flex-wrap gap-2"
      >
        <Input className="min-w-0 flex-1" aria-label={kind === "photo" ? "Buscar fotos" : "Buscar vídeos"} placeholder={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} />
        {providers.length > 1 ? (
          <select
            aria-label="Banco"
            className="h-9 rounded-md border border-border bg-surface px-2 text-sm"
            value={provider ?? ""}
            onChange={(e) => {
              const next = e.target.value as StockProvider
              setProvider(next)
              if (query.trim().length >= 2) run(next)
            }}
          >
            {providers.map((p) => (
              <option key={p.provider} value={p.provider}>{p.label}</option>
            ))}
          </select>
        ) : null}
        <Button type="submit" disabled={searching || query.trim().length < 2}>
          {searching ? <Spinner /> : <Search />} Buscar
        </Button>
      </form>
      {results && results.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nada encontrado{label ? ` no ${label}` : ""}. Tente outras palavras (em inglês costuma render mais resultados){providers.length > 1 ? " ou outro banco" : ""}.</p>
      ) : null}
      {results && results.length > 0 ? (
        <>
          <div className="grid max-h-[46vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {results.map((h) => {
              const key = `${h.provider}:${h.id}`
              const busy = picking === key
              return (
                <button
                  key={key}
                  type="button"
                  disabled={picking !== null}
                  onClick={() => void choose(h)}
                  className="group relative aspect-video overflow-hidden rounded-md border border-border bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-wait"
                >
                  {kind === "video" && h.previewVideo ? (
                    <video
                      src={h.previewVideo}
                      poster={h.preview}
                      muted
                      loop
                      playsInline
                      preload="none"
                      className="size-full object-cover"
                      onMouseEnter={(e) => void e.currentTarget.play().catch(() => undefined)}
                      onMouseLeave={(e) => e.currentTarget.pause()}
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- prévia temporária do banco de mídia
                    <img src={h.preview} alt="" loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" />
                  )}
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/50 px-2 py-1 text-left text-[11px] text-white">
                    {noun}: {h.creditName} / {STOCK_PROVIDER_LABEL[h.provider]}
                  </span>
                  {busy ? (
                    <span className="absolute inset-0 grid place-items-center bg-black/40 text-white">
                      <Spinner />
                      <span className="sr-only">Preparando…</span>
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          {provider === "pixabay" ? (
            <p className="text-xs text-muted-foreground">Imagens e vídeos do Pixabay. Ao escolher, guardamos uma cópia no site (exigência do Pixabay); vídeos podem levar alguns segundos.</p>
          ) : null}
        </>
      ) : null}
      {!results && !error ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {kind === "photo" ? "Busque pelo tipo de negócio, produto ou ambiente." : "Busque pelo tipo de ambiente ou atividade do negócio."}
        </p>
      ) : null}
    </div>
  )
}
