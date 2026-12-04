"use client"

import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { X } from "lucide-react"
import * as React from "react"

/**
 * Seleção múltipla de linhas de uma tabela (página atual). A tabela continua
 * renderizada no servidor; só as caixas de seleção e a barra de ações são
 * de cliente. Ids que saem da página (filtro, paginação) deixam de contar.
 */
interface Selection {
  ids: readonly string[]
  selected: readonly string[]
  isSelected: (id: string) => boolean
  toggle: (id: string, on: boolean) => void
  setAll: (on: boolean) => void
  clear: () => void
}

const SelectionContext = React.createContext<Selection | null>(null)

export function useSelection(): Selection {
  const ctx = React.useContext(SelectionContext)
  if (!ctx) throw new Error("useSelection fora de SelectionProvider")
  return ctx
}

export function SelectionProvider({ ids, children }: { ids: readonly string[]; children: React.ReactNode }) {
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(() => new Set())
  const value = React.useMemo<Selection>(() => {
    // Só os ids presentes na página atual contam.
    const selected = ids.filter((id) => picked.has(id))
    return {
      ids,
      selected,
      isSelected: (id) => picked.has(id) && ids.includes(id),
      toggle: (id, on) =>
        setPicked((prev) => {
          const next = new Set(prev)
          if (on) next.add(id)
          else next.delete(id)
          return next
        }),
      setAll: (on) => setPicked(on ? new Set(ids) : new Set()),
      clear: () => setPicked(new Set()),
    }
  }, [ids, picked])
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>
}

const BOX = "size-4 cursor-pointer rounded accent-[var(--primary)]"

export function SelectAllCheckbox({ label = "Selecionar todos desta página" }: { label?: string }) {
  const { ids, selected, setAll } = useSelection()
  const all = ids.length > 0 && selected.length === ids.length
  const some = selected.length > 0 && !all
  return (
    <input
      type="checkbox"
      aria-label={label}
      className={cn(BOX, "relative z-10 align-middle")}
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = some
      }}
      onChange={(e) => setAll(e.target.checked)}
    />
  )
}

export function RowCheckbox({ id, label }: { id: string; label: string }) {
  const { isSelected, toggle } = useSelection()
  return (
    <input
      type="checkbox"
      aria-label={label}
      // Acima do link que cobre a linha inteira.
      className={cn(BOX, "relative z-10 align-middle")}
      checked={isSelected(id)}
      onChange={(e) => toggle(id, e.target.checked)}
    />
  )
}

/** Barra fixa com a contagem e as ações; aparece quando há itens selecionados. */
export function BulkBar({ noun, children }: { noun: [singular: string, plural: string]; children: React.ReactNode }) {
  const { selected, clear } = useSelection()
  if (selected.length === 0) return null
  return (
    <div
      role="region"
      aria-label="Ações para os itens selecionados"
      className="sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-lg"
    >
      <span className="text-sm font-medium" aria-live="polite">
        {selected.length} {selected.length === 1 ? noun[0] : noun[1]}
      </span>
      <Button variant="ghost" size="sm" onClick={clear}>
        <X aria-hidden /> Limpar seleção
      </Button>
      <div className="ml-auto flex flex-wrap gap-2">{children}</div>
    </div>
  )
}
