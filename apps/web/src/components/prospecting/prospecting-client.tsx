"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Crosshair, Download, Globe, MapPin, Phone, Search, Star, X } from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { FormError } from "@/components/form-error"
import type { MapsConfig } from "@/lib/env"
import { prospectingSearchSchema } from "@/lib/lead-validation"
import { importLeadsAction, searchPlacesAction, type ProspectResult } from "@/server/prospecting-actions"
import { ScoreBadge } from "../leads/lead-badges"
import { ProspectMap } from "./prospect-map"

interface Quota {
  used: number
  limit: number
}

interface SearchState {
  keyword: string
  region: string
  center: { latitude: number; longitude: number } | null
  radiusKm: number
  minRating: number | null
}

const RADIUS_OPTIONS = [1, 2, 5, 10, 20, 50] as const

export function ProspectingClient({
  orgId,
  slug,
  maps,
  initialQuota,
}: {
  orgId: string
  slug: string
  maps: MapsConfig | null
  initialQuota: Quota
}) {
  const [form, setForm] = React.useState<SearchState>({ keyword: "", region: "", center: null, radiusKm: 5, minRating: null })
  const [errors, setErrors] = React.useState<{ keyword?: string; region?: string }>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [lastQuery, setLastQuery] = React.useState<SearchState | null>(null)
  const [results, setResults] = React.useState<ProspectResult[]>([])
  const [searchId, setSearchId] = React.useState<string | null>(null)
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null)
  const [quota, setQuota] = React.useState(initialQuota)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [imported, setImported] = React.useState<Record<string, string>>({})
  const [filters, setFilters] = React.useState({ withoutWebsite: false, withPhone: false, minScore: 0 })
  const [searching, startSearch] = React.useTransition()
  const [importing, startImport] = React.useTransition()

  const quotaLeft = Math.max(0, quota.limit - quota.used)

  const run = (query: SearchState, pageToken: string | null) => {
    setFormError(null)
    startSearch(async () => {
      const result = await searchPlacesAction({ orgId, ...query, pageToken })
      if (!result.ok) {
        setFormError(result.error)
        return
      }
      setQuota(result.data.quota)
      setSearchId(result.data.searchId)
      setNextPageToken(result.data.nextPageToken)
      setLastQuery(query)
      setResults((prev) => {
        if (!pageToken) return result.data.places
        const seen = new Set(prev.map((p) => p.placeId))
        return [...prev, ...result.data.places.filter((p) => !seen.has(p.placeId))]
      })
      if (!pageToken) setSelected(new Set())
    })
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = prospectingSearchSchema.safeParse(form)
    if (!parsed.success) {
      const next: { keyword?: string; region?: string } = {}
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "keyword") next.keyword = issue.message
        if (issue.path[0] === "region") next.region = issue.message
      }
      setErrors(next)
      return
    }
    if (!form.region.trim() && !form.center) {
      setErrors({ region: maps ? "Informe a região ou clique no mapa." : "Informe a região (bairro, cidade ou estado)." })
      return
    }
    setErrors({})
    run(form, null)
  }

  const visible = results.filter(
    (p) =>
      (!filters.withoutWebsite || !p.websiteUrl) &&
      (!filters.withPhone || p.phoneE164) &&
      p.score.score >= filters.minScore,
  )
  const selectable = visible.filter((p) => !p.duplicateOf && !imported[p.placeId])
  const allSelected = selectable.length > 0 && selectable.every((p) => selected.has(p.placeId))

  const toggle = (placeId: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(placeId)) next.delete(placeId)
      else next.add(placeId)
      return next
    })

  const importSelected = () => {
    const items = results.filter((p) => selected.has(p.placeId)).slice(0, 60)
    if (items.length === 0) return
    startImport(async () => {
      const result = await importLeadsAction({
        orgId,
        searchId,
        niche: lastQuery?.keyword ?? null,
        items: items.map((p) => ({
          placeId: p.placeId,
          name: p.name,
          address: p.address,
          city: p.city,
          state: p.state,
          latitude: p.latitude,
          longitude: p.longitude,
          websiteUrl: p.websiteUrl,
          phoneE164: p.phoneE164,
          phoneDisplay: p.phoneDisplay,
          rating: p.rating,
          ratingsCount: p.ratingsCount,
          googleMapsUrl: p.googleMapsUrl,
          category: p.category,
          primaryType: p.primaryType,
          businessStatus: p.businessStatus,
        })),
      })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.message ?? "Importação concluída.")
      setImported((prev) => ({ ...prev, ...result.data.leadIds }))
      setSelected(new Set())
    })
  }

  const points = React.useMemo(
    () =>
      visible.flatMap((p) =>
        p.latitude !== null && p.longitude !== null
          ? [{ id: p.placeId, name: p.name, latitude: p.latitude, longitude: p.longitude, highlighted: !p.websiteUrl }]
          : [],
      ),
    [visible],
  )
  const pickCenter = React.useCallback((center: { latitude: number; longitude: number }) => setForm((f) => ({ ...f, center })), [])

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Nova busca</CardTitle>
          <CardDescription>
            Cada busca (e cada página adicional) consome 1 da quota mensal: {quota.used} de {quota.limit} usadas.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} noValidate className="grid gap-5">
            <FormError message={formError} />
            {quotaLeft === 0 ? <Alert tone="warning">A quota mensal da organização foi atingida.</Alert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-keyword" label="Nicho ou palavra-chave" description="Ex.: padaria, clínica odontológica" error={errors.keyword}>
                {(p) => (
                  <Input
                    {...p}
                    value={form.keyword}
                    maxLength={80}
                    onChange={(e) => setForm((f) => ({ ...f, keyword: e.target.value }))}
                  />
                )}
              </Field>
              <Field id="p-region" label="Região" description="Bairro, cidade ou estado" error={errors.region}>
                {(p) => (
                  <Input
                    {...p}
                    value={form.region}
                    maxLength={120}
                    onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
                  />
                )}
              </Field>
              <Field id="p-rating" label="Avaliação mínima no Google">
                {(p) => (
                  <NativeSelect
                    {...p}
                    value={form.minRating === null ? "" : String(form.minRating)}
                    onChange={(e) => setForm((f) => ({ ...f, minRating: e.target.value ? Number(e.target.value) : null }))}
                  >
                    <option value="">Qualquer</option>
                    <option value="3.5">3,5+</option>
                    <option value="4">4,0+</option>
                    <option value="4.5">4,5+</option>
                  </NativeSelect>
                )}
              </Field>
              {maps ? (
                <Field id="p-radius" label="Raio a partir do centro" description={form.center ? "Centro definido no mapa." : "Clique no mapa para definir o centro."}>
                  {(p) => (
                    <NativeSelect
                      {...p}
                      value={String(form.radiusKm)}
                      disabled={!form.center}
                      onChange={(e) => setForm((f) => ({ ...f, radiusKm: Number(e.target.value) }))}
                    >
                      {RADIUS_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r} km
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              ) : null}
            </div>
            {maps ? (
              <div className="grid gap-2">
                <ProspectMap
                  apiKey={maps.apiKey}
                  mapId={maps.mapId}
                  center={form.center}
                  radiusKm={form.radiusKm}
                  points={points}
                  onPickCenter={pickCenter}
                />
                {form.center ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Crosshair aria-hidden className="size-3.5" />
                    Centro: {form.center.latitude.toFixed(4)}, {form.center.longitude.toFixed(4)}
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, center: null }))}>
                      <X aria-hidden /> Remover
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" loading={searching} disabled={quotaLeft === 0}>
                <Search aria-hidden /> Buscar empresas
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {lastQuery ? (
        <section aria-labelledby="results-title" className="grid gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="results-title" className="text-base font-semibold">
                {results.length} resultado{results.length === 1 ? "" : "s"}
                <span className="font-normal text-muted-foreground"> · exibindo {visible.length}</span>
              </h2>
              <p className="text-sm text-muted-foreground">
                “{lastQuery.keyword}”{lastQuery.region ? ` em ${lastQuery.region}` : ""}. Dados fornecidos pelo Google.
              </p>
            </div>
            <Button onClick={importSelected} disabled={selected.size === 0} loading={importing}>
              <Download aria-hidden /> Importar {selected.size > 0 ? selected.size : ""} selecionado{selected.size === 1 ? "" : "s"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border border-border bg-surface px-4 py-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={filters.withoutWebsite} onCheckedChange={(v) => setFilters((f) => ({ ...f, withoutWebsite: v }))} />
              Somente sem website
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={filters.withPhone} onCheckedChange={(v) => setFilters((f) => ({ ...f, withPhone: v }))} />
              Com telefone
            </label>
            <label className="flex items-center gap-2 text-sm">
              Score mínimo
              <NativeSelect
                aria-label="Score mínimo"
                className="h-8 w-24"
                value={String(filters.minScore)}
                onChange={(e) => setFilters((f) => ({ ...f, minScore: Number(e.target.value) }))}
              >
                <option value="0">0</option>
                <option value="40">40</option>
                <option value="70">70</option>
              </NativeSelect>
            </label>
            {selectable.length > 0 ? (
              <label className="ml-auto flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(allSelected ? new Set() : new Set(selectable.slice(0, 60).map((p) => p.placeId)))
                  }
                />
                Selecionar todos
              </label>
            ) : null}
          </div>

          {visible.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Search />}
                title="Nenhum resultado com estes filtros"
                description="Remova filtros ou refaça a busca com outros termos."
              />
            </Card>
          ) : (
            <ul className="grid gap-2">
              {visible.map((p) => {
                const leadId = imported[p.placeId] ?? p.duplicateOf
                const checkboxId = `sel-${p.placeId}`
                return (
                  <li key={p.placeId} className="flex gap-3 rounded-lg border border-border bg-surface p-3">
                    <div className="pt-0.5">
                      {leadId ? (
                        <span className="sr-only">Já é lead</span>
                      ) : (
                        <input
                          id={checkboxId}
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={selected.has(p.placeId)}
                          onChange={() => toggle(p.placeId)}
                          aria-label={`Selecionar ${p.name}`}
                        />
                      )}
                    </div>
                    <div className="grid min-w-0 flex-1 gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={leadId ? undefined : checkboxId} className="font-medium break-words">
                          {p.name}
                        </label>
                        <ScoreBadge score={p.score.score} />
                        {p.businessStatus && p.businessStatus !== "OPERATIONAL" ? <Badge tone="danger">Fechado</Badge> : null}
                        {leadId ? (
                          <Link href={`/o/${slug}/leads/${leadId}`} className="text-xs text-primary-text hover:underline">
                            {imported[p.placeId] ? "Importado — abrir lead" : "Já é lead — abrir"}
                          </Link>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {p.category ? <span>{p.category}</span> : null}
                        {p.address ? (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <MapPin aria-hidden className="size-3.5 shrink-0" />
                            <span className="truncate">{p.address}</span>
                          </span>
                        ) : null}
                        {p.rating !== null ? (
                          <span className="inline-flex items-center gap-1">
                            <Star aria-hidden className="size-3.5" />
                            {p.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1 })} ({p.ratingsCount ?? 0})
                          </span>
                        ) : null}
                        {p.phoneDisplay ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone aria-hidden className="size-3.5" />
                            {p.phoneDisplay}
                          </span>
                        ) : null}
                        {p.websiteUrl ? (
                          <a href={p.websiteUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 hover:underline">
                            <Globe aria-hidden className="size-3.5" />
                            {new URL(p.websiteUrl).hostname.replace(/^www\./, "")}
                          </a>
                        ) : (
                          <span className="font-medium text-primary-text">Sem website</span>
                        )}
                        {p.googleMapsUrl ? (
                          <a href={p.googleMapsUrl} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
                            Google Maps
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {nextPageToken ? (
            <div className="flex justify-center">
              <Button variant="secondary" loading={searching} disabled={quotaLeft === 0} onClick={() => run(lastQuery, nextPageToken)}>
                Carregar mais resultados (usa 1 da quota)
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
