"use client"

import { Button } from "@leadstudio/ui/button"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Search, X } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import * as React from "react"

interface Option {
  value: string
  label: string
}

/** Filtros da listagem refletidos na URL (compartilháveis e com histórico). */
export function LeadFilters({ stages, members, canSeeOwners }: { stages: Option[]; members: Option[]; canSeeOwners: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, startTransition] = React.useTransition()
  const [q, setQ] = React.useState(params.get("q") ?? "")

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete("page")
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  const hasFilters = ["q", "stage", "owner", "website", "minScore"].some((k) => params.has(k))

  return (
    <div className="grid gap-3" aria-busy={pending}>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          update("q", q.trim() || null)
        }}
      >
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nome"
            aria-label="Buscar leads por nome"
            className="pl-8"
            maxLength={100}
          />
        </div>
        <Button type="submit" variant="secondary" loading={pending}>
          Buscar
        </Button>
      </form>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <NativeSelect aria-label="Estágio" value={params.get("stage") ?? ""} onChange={(e) => update("stage", e.target.value || null)}>
          <option value="">Todos os estágios</option>
          {stages.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Responsável" value={params.get("owner") ?? ""} onChange={(e) => update("owner", e.target.value || null)}>
          <option value="">Qualquer responsável</option>
          <option value="me">Meus leads</option>
          <option value="none">Sem responsável</option>
          {canSeeOwners
            ? members.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))
            : null}
        </NativeSelect>
        <NativeSelect aria-label="Website" value={params.get("website") ?? ""} onChange={(e) => update("website", e.target.value || null)}>
          <option value="">Com ou sem website</option>
          <option value="without">Sem website</option>
          <option value="with">Com website</option>
        </NativeSelect>
        <NativeSelect aria-label="Score mínimo" value={params.get("minScore") ?? ""} onChange={(e) => update("minScore", e.target.value || null)}>
          <option value="">Qualquer score</option>
          <option value="70">Score ≥ 70 (alta)</option>
          <option value="40">Score ≥ 40 (média)</option>
        </NativeSelect>
        <NativeSelect aria-label="Ordenação" value={params.get("sort") ?? "recent"} onChange={(e) => update("sort", e.target.value === "recent" ? null : e.target.value)}>
          <option value="recent">Mais recentes</option>
          <option value="score">Maior score</option>
          <option value="name">Nome (A–Z)</option>
        </NativeSelect>
      </div>
      {hasFilters ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ("")
              // Mantém a pasta aberta e a visualização escolhidas.
              const keep = new URLSearchParams()
              for (const k of ["view", "niche", "city"]) {
                const v = params.get(k)
                if (v) keep.set(k, v)
              }
              const qs = keep.toString()
              startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
            }}
          >
            <X aria-hidden /> Limpar filtros
          </Button>
        </div>
      ) : null}
    </div>
  )
}
