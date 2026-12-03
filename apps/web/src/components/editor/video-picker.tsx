"use client"

import { stockImageUrl, type StockVideo } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@leadstudio/ui/dialog"
import { Input } from "@leadstudio/ui/input"
import { Spinner } from "@leadstudio/ui/spinner"
import { Search } from "lucide-react"
import { useState, useTransition } from "react"
import { searchStockVideosAction } from "@/server/editor-actions"

/**
 * Escolha do vídeo de fundo da abertura no banco licenciado (Pexels, com
 * crédito). A busca passa pelo servidor (a chave nunca chega ao navegador);
 * a prévia toca sem som ao passar o mouse.
 */
export function VideoPicker({ open, onOpenChange, orgId, initialQuery, onPick }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orgId: string
  initialQuery: string
  onPick: (video: StockVideo) => void
}) {
  const [query, setQuery] = useState(initialQuery.slice(0, 80))
  const [results, setResults] = useState<StockVideo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searching, startSearch] = useTransition()

  function search(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    startSearch(async () => {
      const res = await searchStockVideosAction({ orgId, query })
      if (res.ok) setResults(res.data.videos)
      else {
        setResults(null)
        setError(res.error)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Escolher vídeo de fundo</DialogTitle>
          <DialogDescription>
            Vídeos do banco licenciado (Pexels, com crédito ao autor). Visitantes que preferem menos movimento veem só a imagem de capa.
          </DialogDescription>
        </DialogHeader>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <form onSubmit={search} className="flex gap-2">
          <Input aria-label="Buscar vídeos" placeholder="Ex.: coffee shop, barber, ocean" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button type="submit" disabled={searching || query.trim().length < 2}>
            {searching ? <Spinner /> : <Search />} Buscar
          </Button>
        </form>
        {results && results.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum vídeo encontrado. Tente outras palavras (em inglês costuma render mais resultados).</p>
        ) : null}
        {results && results.length > 0 ? (
          <div className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {results.map((v) => (
              <button
                key={v.url}
                type="button"
                onClick={() => {
                  onPick(v)
                  onOpenChange(false)
                }}
                className="group relative aspect-video overflow-hidden rounded-md border border-border bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <video
                  src={v.url}
                  poster={stockImageUrl(v.poster.url, 400)}
                  muted
                  loop
                  playsInline
                  preload="none"
                  className="size-full object-cover"
                  onMouseEnter={(e) => void e.currentTarget.play().catch(() => undefined)}
                  onMouseLeave={(e) => e.currentTarget.pause()}
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/50 px-2 py-1 text-left text-[11px] text-white">Vídeo: {v.credit.name}</span>
              </button>
            ))}
          </div>
        ) : null}
        {!results && !error ? <p className="py-6 text-center text-sm text-muted-foreground">Busque pelo tipo de ambiente ou atividade do negócio.</p> : null}
      </DialogContent>
    </Dialog>
  )
}
