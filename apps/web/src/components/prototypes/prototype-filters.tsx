"use client"

import { Button } from "@leadstudio/ui/button"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Search, X } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import * as React from "react"

interface Option {
  value: string
  count: number
}

const FILTER_KEYS = ["q", "niche", "city", "origin", "status"]

/** Busca e filtros da listagem de protótipos, refletidos na URL. */
export function PrototypeFilters({ niches, places }: { niches: Option[]; places: Option[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, startTransition] = React.useTransition()
  const [q, setQ] = React.useState(params.get("q") ?? "")

  const update = React.useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(params)
      if (value) next.set(key, value)
      else next.delete(key)
      next.delete("page")
      const qs = next.toString()
      startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
    },
    [params, pathname, router],
  )

  // Busca enquanto digita, com uma pequena pausa.
  React.useEffect(() => {
    const value = q.trim()
    if (value === (params.get("q") ?? "")) return
    const timer = setTimeout(() => update("q", value || null), 350)
    return () => clearTimeout(timer)
  }, [q, params, update])

  const hasFilters = FILTER_KEYS.some((k) => params.has(k))

  return (
    <div className="grid gap-3" aria-busy={pending}>
      <form
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          update("q", q.trim() || null)
        }}
      >
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por cliente, protótipo, nicho ou cidade"
          aria-label="Buscar protótipos"
          className="pl-8"
          maxLength={100}
        />
      </form>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <NativeSelect aria-label="Nicho" value={params.get("niche") ?? ""} onChange={(e) => update("niche", e.target.value || null)}>
          <option value="">Todos os nichos</option>
          {niches.map((n) => (
            <option key={n.value} value={n.value}>
              {n.value} ({n.count})
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Cidade" value={params.get("city") ?? ""} onChange={(e) => update("city", e.target.value || null)}>
          <option value="">Todas as cidades</option>
          {places.map((p) => (
            <option key={p.value} value={p.value}>
              {p.value} ({p.count})
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Origem" value={params.get("origin") ?? ""} onChange={(e) => update("origin", e.target.value || null)}>
          <option value="">IA e modelo pronto</option>
          <option value="ai">Gerados com IA</option>
          <option value="template">Modelo pronto</option>
        </NativeSelect>
        <NativeSelect aria-label="Status" value={params.get("status") ?? ""} onChange={(e) => update("status", e.target.value || null)}>
          <option value="">Qualquer status</option>
          <option value="draft">Rascunho</option>
          <option value="published">Publicado</option>
          <option value="archived">Arquivado</option>
        </NativeSelect>
        <NativeSelect
          aria-label="Ordenação"
          className="col-span-2 md:col-span-1"
          value={params.get("sort") ?? "recent"}
          onChange={(e) => update("sort", e.target.value === "recent" ? null : e.target.value)}
        >
          <option value="recent">Mais recentes</option>
          <option value="oldest">Mais antigos</option>
          <option value="name">Cliente (A–Z)</option>
        </NativeSelect>
      </div>
      {hasFilters ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ("")
              startTransition(() => router.replace(pathname, { scroll: false }))
            }}
          >
            <X aria-hidden /> Limpar filtros
          </Button>
        </div>
      ) : null}
    </div>
  )
}
