"use client"

import { cn } from "@leadstudio/ui/cn"
import Link from "next/link"
import { usePathname } from "next/navigation"

export function SettingsTabs({ tabs }: { tabs: { href: string; label: string; exact?: boolean }[] }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Seções das configurações" className="scroll-thin -mx-1 overflow-x-auto px-1">
      <div className="inline-flex gap-1 rounded-full border border-border bg-surface p-1">
        {tabs.map((t) => {
          const active = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`)
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                active && "bg-surface-3 text-foreground",
              )}
            >
              {t.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
