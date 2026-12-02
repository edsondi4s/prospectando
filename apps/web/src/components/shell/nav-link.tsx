"use client"

import { cn } from "@leadstudio/ui/cn"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type * as React from "react"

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
        "group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        active && "bg-surface-2 text-foreground shadow-[inset_0_0_0_1px_var(--border)] [&_svg]:text-primary-text",
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </Link>
  )
}
