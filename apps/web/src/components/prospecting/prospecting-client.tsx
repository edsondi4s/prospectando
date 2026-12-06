"use client"

import { matchNiches, NICHE_CATALOG, POPULAR_NICHES } from "@leadstudio/core/niches"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Download, ExternalLink, Globe, Mail, MapPin, Phone, Search, Sparkles } from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { prospectingSearchSchema, type PlaceInput } from "@/lib/lead-validation"
import { importLeadsAction, searchPlacesAction, type CepOutcome, type ProspectResult, type SearchOutcome } from "@/server/prospecting-actions"
import { ScoreBadge } from "../leads/lead-badges"
import { ProspectingGlobe, type GlobePhase } from "./prospecting-globe"
import { RegionCombobox } from "./region-combobox"

interface Quota {
  used: number
  limit: number
}

interface SearchState {
  keyword: string
  region: string
  /** Centro do bairro quando a região veio de um CEP (busca num raio fixo). */
  center: { latitude: number; longitude: number } | null
  radiusKm: number
  /** Quantidade de leads a prospectar. */
  limit: number
  /** Cidade ou estado escolhido na lista; null quando a região é texto livre. */
  place: PlaceInput | null
}

type SearchArea = NonNullable<SearchOutcome["area"]>

/** Centro da área buscada; sem área, a média dos pontos encontrados. */
function focusOf(area: SearchArea | null, points: { latitude: number; longitude: number }[]): [number, number] | null {
  if (area?.kind === "circle") return [area.latitude, area.longitude]
  if (area?.kind === "bbox") return [(area.south + area.north) / 2, (area.west + area.east) / 2]
  if (points.length === 0) return null
  return [points.reduce((s, p) => s + p.latitude, 0) / points.length, points.reduce((s, p) => s + p.longitude, 0) / points.length]
}

const NICHE_LABELS = NICHE_CATALOG.map((n) => n.label)

/** Explica como o termo será buscado: por categoria do catálogo ou pelo nome. */
function nicheHint(keyword: string): string {
  if (keyword.trim().length < 2) return "Escolha um nicho da lista ou digite um termo livre."
  const found = matchNiches(keyword)
  if (found.length === 0) return "Termo livre: buscaremos pelo nome dos estabelecimentos."
  return `Nicho reconhecido: ${found.map((n) => n.label).join(", ")} (busca por categoria, mais completa).`
}

/** Raio usado quando a região vem de um CEP. */
const CEP_RADIUS_KM = 2
const LIMIT_OPTIONS = [10, 20, 50, 100] as const

export function ProspectingClient({
  orgId,
  slug,
  initialQuota,
}: {
  orgId: string
  slug: string
  initialQuota: Quota
}) {
  const [form, setForm] = React.useState<SearchState>({ keyword: "", region: "", center: null, radiusKm: CEP_RADIUS_KM, limit: 20, place: null })
  const [errors, setErrors] = React.useState<{ keyword?: string; region?: string }>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [lastQuery, setLastQuery] = React.useState<SearchState | null>(null)
  const [results, setResults] = React.useState<ProspectResult[]>([])
  const [searchId, setSearchId] = React.useState<string | null>(null)
  const [summary, setSummary] = React.useState<{ total: number; regionLabel: string | null; area: SearchArea | null } | null>(null)
  const [quota, setQuota] = React.useState(initialQuota)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [imported, setImported] = React.useState<Record<string, string>>({})
  const [filters, setFilters] = React.useState({ withoutWebsite: false, withPhone: false, minScore: 0 })
  const [searching, startSearch] = React.useTransition()
  const [importing, startImport] = React.useTransition()

  const quotaLeft = Math.max(0, quota.limit - quota.used)

  const run = (query: SearchState) => {
    setFormError(null)
    startSearch(async () => {
      const result = await searchPlacesAction({ orgId, ...query })
      if (!result.ok) {
        setFormError(result.error)
        return
      }
      setQuota(result.data.quota)
      setSearchId(result.data.searchId)
      setSummary({ total: result.data.total, regionLabel: result.data.regionLabel, area: result.data.area })
      setLastQuery(query)
      setResults(result.data.places)
      setSelected(new Set())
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
    if (!form.region.trim() && !form.center && !form.place) {
      setErrors({ region: "Informe a região." })
      return
    }
    setErrors({})
    run(form)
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
          email: p.email,
          category: p.category,
          primaryType: p.primaryType,
          openingHours: p.openingHours,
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

  const selectPlace = (place: PlaceInput, label: string) => setForm((f) => ({ ...f, region: label, place, center: null }))

  /** CEP: busca num raio fixo em torno do bairro; sem o bairro, na cidade do CEP. */
  const selectCep = (cep: CepOutcome) =>
    setForm((f) =>
      cep.center
        ? { ...f, region: cep.label, place: null, center: cep.center, radiusKm: CEP_RADIUS_KM }
        : { ...f, region: cep.label, place: cep.city, center: null },
    )

  const changeRegionText = (text: string) => setForm((f) => ({ ...f, region: text, place: null, center: null }))

  const globePoints = results.flatMap((p) =>
    p.latitude != null && p.longitude != null ? [{ latitude: p.latitude, longitude: p.longitude, score: p.score.score }] : [],
  )
  const where = lastQuery?.center ? `num raio de ${lastQuery.radiusKm} km de ${lastQuery.region}` : summary?.regionLabel ? `em ${summary.regionLabel}` : ""
  const phase: GlobePhase = searching ? "searching" : results.length > 0 ? "results" : lastQuery ? "empty" : "idle"
  const globeText: Record<GlobePhase, { title: string; description: string }> = {
    idle: {
      title: "Encontre empresas para prospectar",
      description: "Escolha o nicho e a região e clique em Buscar empresas. O globo vai até a região e marca cada empresa encontrada.",
    },
    searching: {
      title: `Buscando “${form.keyword.trim() || lastQuery?.keyword || "empresas"}”${form.region.trim() ? ` em ${form.region.trim()}` : ""}…`,
      description: "Consultando o OpenStreetMap. Pode levar alguns segundos, principalmente em cidades grandes.",
    },
    results: {
      title: `${results.length} empresa${results.length === 1 ? "" : "s"} ${where}`.trim(),
      description: `${globePoints.length} no mapa. Arraste o globo para girar. A cor de cada ponto mostra o score da oportunidade.`,
    },
    empty: {
      title: "Nenhuma empresa encontrada",
      description: `Nada para “${lastQuery?.keyword ?? ""}”${where ? ` ${where}` : ""}. Tente outro nicho, uma região maior ou um nicho da lista.`,
    },
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
      <Card className="lg:sticky lg:top-6 lg:self-start">
        <CardHeader>
          <CardTitle>Nova busca</CardTitle>
          <CardDescription>
            Busca gratuita em dados abertos do OpenStreetMap. Cada busca consome 1 da quota mensal: {quota.used} de {quota.limit} usadas.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} noValidate className="grid gap-5">
            <FormError message={formError} />
            {quotaLeft === 0 ? <Alert tone="warning">A quota mensal da organização foi atingida.</Alert> : null}
            <div className="grid gap-4">
              <Field id="p-keyword" label="Nicho ou palavra-chave" description={nicheHint(form.keyword)} error={errors.keyword}>
                {(p) => (
                  <>
                    <Input
                      {...p}
                      list="p-keyword-niches"
                      autoComplete="off"
                      placeholder="Ex.: padaria, dentista, pet shop"
                      value={form.keyword}
                      maxLength={80}
                      onChange={(e) => setForm((f) => ({ ...f, keyword: e.target.value }))}
                    />
                    <datalist id="p-keyword-niches">
                      {NICHE_LABELS.map((label) => (
                        <option key={label} value={label} />
                      ))}
                    </datalist>
                  </>
                )}
              </Field>
              <Field
                id="p-region"
                label="Região"
                description={
                  form.center
                    ? `CEP: busca num raio de ${form.radiusKm} km do bairro.`
                    : form.place
                      ? form.place.kind === "state"
                        ? "Estado inteiro: use um nicho da lista."
                        : "Cidade inteira, pelo limite oficial do município."
                      : "Cidade, estado, bairro + cidade ou CEP."
                }
                error={errors.region}
              >
                {(p) => (
                  <RegionCombobox
                    orgId={orgId}
                    fieldProps={p}
                    value={form.region}
                    onTextChange={changeRegionText}
                    onSelectPlace={selectPlace}
                    onSelectCep={selectCep}
                  />
                )}
              </Field>
              <div className="grid gap-2">
                <span id="p-popular-label" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Sparkles aria-hidden className="size-3.5" /> Nichos populares
                </span>
                <div role="group" aria-labelledby="p-popular-label" className="flex flex-wrap gap-2">
                  {POPULAR_NICHES.map((label) => {
                    const active = form.keyword.trim().toLowerCase() === label.toLowerCase()
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setForm((f) => ({ ...f, keyword: label }))}
                        className={`rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/20 ${
                          active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-muted"
                        }`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <Field
                id="p-limit"
                label="Quantidade de leads"
                description="Os mais promissores primeiro. Quantidades menores deixam a busca mais rápida."
              >
                {(p) => (
                  <NativeSelect {...p} value={String(form.limit)} onChange={(e) => setForm((f) => ({ ...f, limit: Number(e.target.value) }))}>
                    {LIMIT_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        Até {n} leads
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            </div>
            <div className="flex">
              <Button type="submit" className="w-full" loading={searching} disabled={quotaLeft === 0}>
                <Search aria-hidden /> Buscar empresas
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section aria-labelledby="results-title" aria-busy={searching} className="flex min-w-0 flex-col gap-4">
      <ProspectingGlobe
        phase={phase}
        focus={focusOf(summary?.area ?? null, globePoints)}
        points={globePoints}
        title={globeText[phase].title}
        description={globeText[phase].description}
        compact={phase === "results"}
      />
      {phase !== "results" || !lastQuery ? null : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-base font-semibold">
                {results.length} resultado{results.length === 1 ? "" : "s"}
                {summary && summary.total > results.length ? (
                  <span className="font-normal text-muted-foreground"> de {summary.total} (os mais promissores)</span>
                ) : null}
                <span className="font-normal text-muted-foreground"> · exibindo {visible.length}</span>
              </h3>
              <p className="text-sm text-muted-foreground">
                “{lastQuery.keyword}”{lastQuery.center ? ` num raio de ${lastQuery.radiusKm} km de ${lastQuery.region}` : summary?.regionLabel ? ` em ${summary.regionLabel}` : ""}. Dados ©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">
                  colaboradores do OpenStreetMap
                </a>
                .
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
                        {p.phoneDisplay ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone aria-hidden className="size-3.5" />
                            {p.phoneDisplay}
                          </span>
                        ) : null}
                        {p.email ? (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <Mail aria-hidden className="size-3.5 shrink-0" />
                            <span className="truncate">{p.email}</span>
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
                        <a href={p.osmUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 hover:underline">
                          <ExternalLink aria-hidden className="size-3.5" />
                          OpenStreetMap
                        </a>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      </section>
    </div>
  )
}
