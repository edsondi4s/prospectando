"use client"

import {
  closestCorners,
  DndContext,
  MeasuringStrategy,
  pointerWithin,
  type CollisionDetection,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import type { TagColor } from "@leadstudio/db"
import { Avatar } from "@leadstudio/ui/avatar"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@leadstudio/ui/dropdown-menu"
import { toast } from "@leadstudio/ui/toaster"
import { GripVertical, MoreHorizontal } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { moveCardAction } from "@/server/lead-actions"
import { ColorBadge, ScoreBadge } from "../leads/lead-badges"
import { AddStageColumn, StageMenu } from "./stage-controls"

export interface BoardStage {
  id: string
  name: string
  color: TagColor
  total: number
  fixed: boolean
}

export interface BoardCard {
  id: string
  stageId: string
  leadId: string
  name: string
  niche: string | null
  score: number
  hasWebsite: boolean
  ownerName: string | null
}

type Columns = Record<string, string[]>

function buildColumns(stages: BoardStage[], cards: BoardCard[]): Columns {
  const columns: Columns = Object.fromEntries(stages.map((s) => [s.id, [] as string[]]))
  for (const card of cards) columns[card.stageId]?.push(card.id)
  return columns
}

function findStage(columns: Columns, id: string): string | undefined {
  if (id in columns) return id
  return Object.keys(columns).find((stageId) => columns[stageId]?.includes(id))
}

export function PipelineBoard({
  orgId,
  slug,
  stages,
  cards,
  canWrite,
  canManageStages = false,
}: {
  orgId: string
  slug: string
  stages: BoardStage[]
  cards: BoardCard[]
  canWrite: boolean
  canManageStages?: boolean
}) {
  const router = useRouter()
  const cardById = React.useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const stageName = React.useMemo(() => new Map(stages.map((s) => [s.id, s.name])), [stages])
  const [columns, setColumns] = React.useState<Columns>(() => buildColumns(stages, cards))
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const snapshot = React.useRef<Columns | null>(null)
  const [pending, startTransition] = React.useTransition()
  const stageIds = React.useMemo(() => new Set(stages.map((s) => s.id)), [stages])

  // Soltar pelo ponteiro: a coluna inteira (inclusive vazia ou rolada) recebe o cartão;
  // sobre um cartão, ele define a posição. Teclado usa a distância entre cantos.
  const collision = React.useCallback<CollisionDetection>(
    (args) => {
      if (args.pointerCoordinates) {
        const hits = pointerWithin(args)
        if (hits.length > 0) {
          const cardsHit = hits.filter((h) => !stageIds.has(String(h.id)))
          return cardsHit.length > 0 ? cardsHit : hits
        }
      }
      return closestCorners(args)
    },
    [stageIds],
  )

  // Atualiza sozinho (protótipo pronto, site publicado…) a cada 15 s com a aba visível,
  // e ao voltar para a aba; nunca no meio de um arraste ou de uma gravação.
  const busy = React.useRef(false)
  React.useEffect(() => {
    busy.current = activeId !== null || pending
  }, [activeId, pending])
  React.useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && !busy.current) router.refresh()
    }
    const id = window.setInterval(refresh, 15_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(id)
      window.removeEventListener("focus", refresh)
    }
  }, [router])

  // Ressincroniza com os dados do servidor após router.refresh() (sem efeito).
  const [source, setSource] = React.useState({ stages, cards })
  if ((source.stages !== stages || source.cards !== cards) && activeId === null) {
    setSource({ stages, cards })
    setColumns(buildColumns(stages, cards))
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const persist = (cardId: string, stageId: string, next: Columns) => {
    const list = next[stageId] ?? []
    const index = list.indexOf(cardId)
    const beforeId = index > 0 ? (list[index - 1] ?? null) : null
    const afterId = index >= 0 && index < list.length - 1 ? (list[index + 1] ?? null) : null
    const previous = snapshot.current
    startTransition(async () => {
      const result = await moveCardAction({ orgId, cardId, stageId, beforeId, afterId })
      if (!result.ok) {
        if (previous) setColumns(previous)
        toast.error(result.error)
        return
      }
      router.refresh()
    })
  }

  const moveTo = (cardId: string, stageId: string) => {
    const from = findStage(columns, cardId)
    if (!from || from === stageId) return
    snapshot.current = columns
    const next: Columns = {
      ...columns,
      [from]: (columns[from] ?? []).filter((id) => id !== cardId),
      [stageId]: [...(columns[stageId] ?? []), cardId],
    }
    setColumns(next)
    persist(cardId, stageId, next)
    toast.success(`Movido para ${stageName.get(stageId) ?? "o estágio"}.`)
  }

  const onDragStart = ({ active }: DragStartEvent) => {
    snapshot.current = columns
    setActiveId(String(active.id))
  }

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return
    const activeKey = String(active.id)
    const overKey = String(over.id)
    const from = findStage(columns, activeKey)
    const to = findStage(columns, overKey)
    if (!from || !to || from === to) return
    setColumns((prev) => {
      const source = (prev[from] ?? []).filter((id) => id !== activeKey)
      const target = [...(prev[to] ?? [])]
      const overIndex = target.indexOf(overKey)
      target.splice(overIndex >= 0 ? overIndex : target.length, 0, activeKey)
      return { ...prev, [from]: source, [to]: target }
    })
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null)
    const activeKey = String(active.id)
    const original = snapshot.current ? findStage(snapshot.current, activeKey) : undefined
    if (!over) {
      if (snapshot.current) setColumns(snapshot.current)
      return
    }
    const stageId = findStage(columns, activeKey)
    if (!stageId) return
    let next = columns
    const list = columns[stageId] ?? []
    const oldIndex = list.indexOf(activeKey)
    const newIndex = list.indexOf(String(over.id))
    if (newIndex >= 0 && oldIndex !== newIndex) {
      next = { ...columns, [stageId]: arrayMove(list, oldIndex, newIndex) }
      setColumns(next)
    }
    const originalIndex = original ? (snapshot.current?.[original] ?? []).indexOf(activeKey) : -1
    const finalIndex = (next[stageId] ?? []).indexOf(activeKey)
    if (original === stageId && originalIndex === finalIndex) return
    persist(activeKey, stageId, next)
  }

  const label = (id: string | number) => cardById.get(String(id))?.name ?? "cartão"
  const where = (id: string | number | undefined) => {
    if (id === undefined) return ""
    const stage = findStage(columns, String(id))
    return stage ? stageName.get(stage) ?? "" : ""
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${label(active.id)} selecionado. Use as setas para mover e espaço para soltar.`,
    onDragOver: ({ active, over }) => (over ? `${label(active.id)} sobre ${where(over.id)}.` : `${label(active.id)} fora de uma coluna.`),
    onDragEnd: ({ active, over }) => (over ? `${label(active.id)} solto em ${where(over.id)}.` : `${label(active.id)} devolvido.`),
    onDragCancel: ({ active }) => `Movimento de ${label(active.id)} cancelado.`,
  }

  const active = activeId ? cardById.get(activeId) : undefined

  // O quadro vai do ponto onde começa até o fim da tela (com uma folga), sem
  // criar rolagem na página: cada coluna rola por dentro.
  const boardRef = React.useRef<HTMLDivElement>(null)
  const [boardHeight, setBoardHeight] = React.useState<number | null>(null)
  React.useLayoutEffect(() => {
    const el = boardRef.current
    if (!el) return
    const fit = () => {
      const rect = el.getBoundingClientRect()
      const top = rect.top + window.scrollY
      // Margem do conteúdo abaixo do quadro (o bloco que envolve a página).
      const wrapper = el.closest("main")?.firstElementChild
      const below = wrapper ? Math.max(0, wrapper.getBoundingClientRect().bottom - rect.bottom) : 24
      setBoardHeight(Math.max(352, Math.floor(window.innerHeight - top - below)))
    }
    fit()
    window.addEventListener("resize", fit)
    const ro = new ResizeObserver(fit)
    if (el.parentElement) ro.observe(el.parentElement)
    return () => {
      window.removeEventListener("resize", fit)
      ro.disconnect()
    }
  }, [])

  return (
    <DndContext
      id="pipeline-board"
      sensors={sensors}
      collisionDetection={collision}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null)
        if (snapshot.current) setColumns(snapshot.current)
      }}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Pressione espaço para pegar o cartão, use as setas para mover entre posições e colunas, espaço para soltar ou Esc para cancelar.",
        },
      }}
    >
      <div
        ref={boardRef}
        style={boardHeight ? { height: boardHeight } : undefined}
        className="scroll-thin relative -mx-4 h-[calc(100dvh-14rem)] min-h-[22rem] overflow-x-auto overflow-y-hidden px-4 pb-2 sm:-mx-8 sm:px-8"
        role="region"
        aria-label="Quadro do pipeline"
        tabIndex={0}
      >
        <ol className="flex h-full min-w-max gap-3">
          {stages.map((stage) => (
            <Column
              key={stage.id}
              stage={stage}
              ids={columns[stage.id] ?? []}
              cardById={cardById}
              slug={slug}
              canWrite={canWrite}
              stages={stages}
              onMove={moveTo}
              menu={canManageStages ? <StageMenu orgId={orgId} stage={stage} stages={stages} /> : null}
            />
          ))}
          {canManageStages ? <AddStageColumn orgId={orgId} count={stages.length} /> : null}
        </ol>
      </div>
      <DragOverlay>{active ? <CardView card={active} slug={slug} overlay /> : null}</DragOverlay>
    </DndContext>
  )
}

function Column({
  stage,
  ids,
  cardById,
  slug,
  canWrite,
  stages,
  onMove,
  menu,
}: {
  stage: BoardStage
  ids: string[]
  cardById: Map<string, BoardCard>
  slug: string
  canWrite: boolean
  stages: BoardStage[]
  onMove: (cardId: string, stageId: string) => void
  menu?: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, disabled: !canWrite })
  const headingId = `stage-${stage.id}`
  const hidden = Math.max(0, stage.total - ids.length)
  return (
    <li
      ref={setNodeRef}
      className={cn("flex h-full min-h-0 w-72 shrink-0 flex-col rounded-xl border border-border bg-surface/60 transition-colors", isOver && "border-primary/50 bg-primary-soft/40")}
      aria-labelledby={headingId}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <h2 id={headingId} className="truncate text-sm font-medium">
          <ColorBadge color={stage.color} className="mr-1.5 align-middle">
            {ids.length + hidden}
          </ColorBadge>
          {stage.name}
        </h2>
        {menu}
      </div>
      <SortableContext id={stage.id} items={ids} strategy={verticalListSortingStrategy} disabled={!canWrite}>
        <ul className="scroll-thin relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-2">
          {ids.map((id) => {
            const card = cardById.get(id)
            return card ? <SortableCard key={id} card={card} slug={slug} canWrite={canWrite} stages={stages} onMove={onMove} /> : null
          })}
          {ids.length === 0 ? <li className="px-2 py-6 text-center text-xs text-muted-foreground">Nenhum lead</li> : null}
        </ul>
      </SortableContext>
      {hidden > 0 ? (
        <Link href={`/o/${slug}/leads?stage=${stage.id}`} className="shrink-0 border-t border-border px-3 py-2 text-xs text-primary-text hover:underline">
          Ver mais {hidden} na lista
        </Link>
      ) : null}
    </li>
  )
}

function SortableCard({
  card,
  slug,
  canWrite,
  stages,
  onMove,
}: {
  card: BoardCard
  slug: string
  canWrite: boolean
  stages: BoardStage[]
  onMove: (cardId: string, stageId: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: !canWrite,
  })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(isDragging && "opacity-40")}>
      <CardView
        card={card}
        slug={slug}
        handle={
          canWrite ? (
            <button
              ref={setActivatorNodeRef}
              type="button"
              className="-ml-1 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              aria-label={`Arrastar ${card.name}`}
              {...attributes}
              {...listeners}
            >
              <GripVertical className="size-4" aria-hidden />
            </button>
          ) : null
        }
        menu={
          canWrite ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Mover ${card.name} para…`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Mover para</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={card.stageId} onValueChange={(value) => onMove(card.id, value)}>
                  {stages.map((s) => (
                    <DropdownMenuRadioItem key={s.id} value={s.id}>
                      {s.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />
    </li>
  )
}

function CardView({
  card,
  slug,
  handle,
  menu,
  overlay = false,
}: {
  card: BoardCard
  slug: string
  handle?: React.ReactNode
  menu?: React.ReactNode
  overlay?: boolean
}) {
  return (
    <article
      className={cn(
        "grid gap-2 rounded-lg border border-border bg-surface p-2.5 shadow-xs",
        overlay && "rotate-1 cursor-grabbing shadow-lg ring-1 ring-primary/40",
      )}
    >
      <div className="flex items-start gap-1.5">
        {handle}
        <Link href={`/o/${slug}/leads/${card.leadId}`} className="min-w-0 flex-1 text-sm leading-snug font-medium break-words hover:underline">
          {card.name}
        </Link>
        {menu}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <ScoreBadge score={card.score} />
        {card.niche ? <span className="truncate text-xs text-muted-foreground">{card.niche}</span> : null}
        {!card.hasWebsite ? <span className="text-xs text-primary-text">sem site</span> : null}
        {card.ownerName ? <Avatar name={card.ownerName} className="ml-auto size-5 text-[9px]" title={card.ownerName} /> : null}
      </div>
    </article>
  )
}
