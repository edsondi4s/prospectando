"use client"

import { cn } from "@leadstudio/ui/cn"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import * as React from "react"

export function NavLink({
  href,
  icon,
  children,
  exact = false,
  onNavigate,
}: {
  href: string
  icon: React.ReactNode
  children: React.ReactNode
  exact?: boolean
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-9 items-center gap-3 rounded-full px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        active && "bg-surface-2 text-foreground shadow-[inset_0_0_0_1px_var(--border)] [&_svg]:text-primary-text",
      )}
    >
      {icon}
      <span className="side-fade truncate">{children}</span>
    </Link>
  )
}

export interface NavNiche {
  value: string
  count: number
}

const countFmt = new Intl.NumberFormat("pt-BR")

/**
 * Item do menu com contador e uma seta que abre os nichos daquela lista;
 * cada nicho leva à mesma lista já filtrada por ele.
 */
export function NavGroup({
  href,
  icon,
  children,
  count,
  niches,
  onNavigate,
}: {
  href: string
  icon: React.ReactNode
  children: React.ReactNode
  count: number
  niches: NavNiche[]
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const params = useSearchParams()
  const here = pathname === href
  const active = here || pathname.startsWith(`${href}/`)
  const currentNiche = here ? params.get("niche") : null
  const [open, setOpen] = React.useState(currentNiche !== null)
  const listId = React.useId()
  const label = typeof children === "string" ? children : "lista"

  return (
    <div>
      <div
        className={cn(
          "group flex h-9 items-center rounded-full text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
          active && !currentNiche && "bg-surface-2 text-foreground shadow-[inset_0_0_0_1px_var(--border)]",
        )}
      >
        <Link
          href={href}
          onClick={onNavigate}
          aria-current={here && !currentNiche ? "page" : undefined}
          className={cn("flex h-9 min-w-0 flex-1 items-center gap-3 pr-1.5 pl-3 [&_svg]:size-4 [&_svg]:shrink-0", active && "[&_svg]:text-primary-text")}
        >
          {icon}
          <span className="side-fade truncate">{children}</span>
          <span className="side-hide ml-auto rounded-full bg-surface-3 px-1.5 text-2xs leading-4 text-muted-foreground tabular-nums" aria-label={`${countFmt.format(count)} no total`}>
            {countFmt.format(count)}
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${open ? "Recolher" : "Mostrar"} nichos de ${label}`}
          disabled={niches.length === 0}
          className="side-hide mr-1 flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-40 [&_svg]:size-3.5"
        >
          <ChevronRight aria-hidden className={cn("transition-transform", open && niches.length > 0 && "rotate-90")} />
        </button>
      </div>
      {open && niches.length > 0 ? (
        <ul id={listId} className="side-hide mt-0.5 ml-[1.0625rem] grid gap-0.5 border-l border-border pl-2">
          {niches.map((n) => {
            const selected = currentNiche === n.value
            return (
              <li key={n.value}>
                <Link
                  href={`${href}?niche=${encodeURIComponent(n.value)}`}
                  onClick={onNavigate}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex h-7 items-center gap-2 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
                    selected && "bg-surface-2 font-medium text-foreground",
                  )}
                >
                  <span className="truncate">{n.value}</span>
                  <span className="ml-auto text-2xs tabular-nums">{countFmt.format(n.count)}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
