"use client"

import type { Locality } from "@leadstudio/core/localities"
import { Input } from "@leadstudio/ui/input"
import { Building2, Loader2, Map as MapIcon, MapPinned } from "lucide-react"
import * as React from "react"
import type { PlaceInput } from "@/lib/lead-validation"
import { lookupCepAction, searchLocalitiesAction, type CepOutcome } from "@/server/prospecting-actions"

type Option = { key: string; kind: "locality"; locality: Locality } | { key: string; kind: "cep"; cep: CepOutcome }

/** "01310-100", "01310100", "01310": começa com dígitos → tratar como CEP. */
function cepDigits(value: string): string | null {
  const trimmed = value.trim()
  if (!/^\d[\d.\s-]*$/.test(trimmed)) return null
  return trimmed.replace(/\D/g, "")
}

export function localityLabel(locality: Locality): string {
  return locality.kind === "city" ? `${locality.name} - ${locality.uf}` : `${locality.name} (estado)`
}

export interface RegionComboboxProps {
  orgId: string
  fieldProps: { id: string; "aria-invalid": boolean | undefined; "aria-describedby": string | undefined }
  value: string
  onTextChange: (text: string) => void
  onSelectPlace: (place: PlaceInput, label: string) => void
  onSelectCep: (cep: CepOutcome) => void
}

/**
 * Autocomplete acessível (padrão combobox da WAI-ARIA): cidades e estados do IBGE
 * e CEP pelo ViaCEP. Texto livre continua valendo (ex.: bairro + cidade).
 */
export function RegionCombobox({ orgId, fieldProps, value, onTextChange, onSelectPlace, onSelectCep }: RegionComboboxProps) {
  const listId = `${fieldProps.id}-listbox`
  const [options, setOptions] = React.useState<Option[]>([])
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  // Só movimento real do mouse muda a opção ativa: a lista que abre (ou muda)
  // sob um ponteiro parado não pode roubar a seleção feita pelo teclado.
  const pointer = React.useRef<{ x: number; y: number } | null>(null)
  const onOptionMouseMove = (index: number) => (e: React.MouseEvent) => {
    const last = pointer.current
    pointer.current = { x: e.clientX, y: e.clientY }
    if (!last || (last.x === e.clientX && last.y === e.clientY)) return
    setActive(index)
  }
  const [loading, setLoading] = React.useState(false)
  const [message, setMessage] = React.useState<string | null>(null)
  const requestRef = React.useRef(0)
  const timerRef = React.useRef<number | undefined>(undefined)

  React.useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const lookup = async (id: number, text: string, digits: string | null) => {
    setLoading(true)
    try {
      if (digits !== null) {
        const result = await lookupCepAction({ orgId, cep: digits })
        if (id !== requestRef.current) return
        if (result.ok) setOptions([{ key: `cep-${result.data.cep}`, kind: "cep", cep: result.data }])
        else {
          setOptions([])
          setMessage(result.error)
        }
      } else {
        const result = await searchLocalitiesAction({ orgId, query: text })
        if (id !== requestRef.current) return
        const items = result.ok ? result.data : []
        setOptions(
          items.map((locality) => ({
            key: locality.kind === "city" ? `city-${locality.ibge}` : `state-${locality.uf}`,
            kind: "locality",
            locality,
          })),
        )
        if (!result.ok) setMessage(result.error)
        else if (items.length === 0) setMessage("Nenhuma cidade ou estado encontrado. Você pode buscar pelo texto digitado.")
      }
      setActive(-1)
      setOpen(true)
    } finally {
      if (id === requestRef.current) setLoading(false)
    }
  }

  const handleChange = (raw: string) => {
    onTextChange(raw)
    window.clearTimeout(timerRef.current)
    const id = ++requestRef.current
    const text = raw.trim()
    const digits = cepDigits(text)
    setMessage(null)
    setActive(-1)
    setLoading(false)

    if (digits !== null && digits.length !== 8) {
      setOptions([])
      setOpen(digits.length > 0)
      setMessage(digits.length > 8 ? "CEP inválido." : "Digite os 8 dígitos do CEP.")
      return
    }
    if (digits === null && text.length < 2) {
      setOptions([])
      setOpen(false)
      return
    }
    timerRef.current = window.setTimeout(() => void lookup(id, text, digits), digits !== null ? 0 : 200)
  }

  const choose = (option: Option) => {
    requestRef.current += 1
    setOpen(false)
    setOptions([])
    setActive(-1)
    if (option.kind === "cep") onSelectCep(option.cep)
    else {
      const { locality } = option
      const place: PlaceInput =
        locality.kind === "city"
          ? { kind: "city", ibge: locality.ibge, name: locality.name, uf: locality.uf }
          : { kind: "state", uf: locality.uf, name: locality.name }
      onSelectPlace(place, localityLabel(locality))
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      if (!open && options.length > 0) setOpen(true)
      setActive((i) => (options.length === 0 ? -1 : (i + 1) % options.length))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => (options.length === 0 ? -1 : i <= 0 ? options.length - 1 : i - 1))
    } else if (e.key === "Enter" && open && active >= 0) {
      const option = options[active]
      if (option) {
        e.preventDefault()
        choose(option)
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault()
      setOpen(false)
    }
  }

  const showList = open && (options.length > 0 || message !== null || loading)
  const activeId = active >= 0 && options[active] ? `${listId}-${options[active].key}` : undefined

  return (
    <div className="relative">
      <Input
        {...fieldProps}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={activeId}
        autoComplete="off"
        value={value}
        maxLength={120}
        placeholder="Cidade, estado, bairro ou CEP"
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => {
          if (options.length > 0) setOpen(true)
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
      />
      {loading ? <Loader2 aria-hidden className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}
      <div
        hidden={!showList}
        className="absolute z-[1000] mt-1 max-h-72 w-full overflow-auto rounded-md border border-border bg-surface p-1 shadow-lg"
      >
      <ul id={listId} role="listbox" aria-label="Sugestões de região">
        {options.map((option, index) => {
          const selected = index === active
          return (
            <li
              key={option.key}
              id={`${listId}-${option.key}`}
              role="option"
              aria-selected={selected}
              className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm ${selected ? "bg-muted" : "hover:bg-muted"}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={onOptionMouseMove(index)}
              onClick={() => choose(option)}
            >
              {option.kind === "cep" ? (
                <>
                  <MapPinned aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span>
                    <span className="font-medium">CEP {option.cep.cep}</span>{" "}
                    <span className="text-muted-foreground">· {option.cep.label}</span>
                  </span>
                </>
              ) : option.locality.kind === "city" ? (
                <>
                  <Building2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span>
                    {option.locality.name} <span className="text-muted-foreground">- {option.locality.uf}</span>
                  </span>
                </>
              ) : (
                <>
                  <MapIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span>
                    {option.locality.name} <span className="text-muted-foreground">(estado inteiro)</span>
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      <p aria-live="polite" className="px-2 text-xs text-muted-foreground empty:hidden">
        {message ?? (loading && options.length === 0 ? "Buscando…" : "")}
      </p>
      </div>
    </div>
  )
}
