"use client"

import { ROLE_LABELS, type OrgRole } from "@leadstudio/security"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@leadstudio/ui/dropdown-menu"
import { ChevronsUpDown, Plus } from "lucide-react"
import { useRouter } from "next/navigation"

export interface OrgOption {
  slug: string
  name: string
  role: OrgRole
}

export function OrgSwitcher({ current, organizations }: { current: OrgOption | null; organizations: OrgOption[] }) {
  const router = useRouter()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-primary to-secondary text-xs font-semibold text-white">
          {(current?.name ?? "?").slice(0, 1).toUpperCase()}
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-[13px] font-semibold">{current?.name ?? "Selecione uma organização"}</span>
          {current ? <span className="truncate text-2xs text-muted-foreground">{ROLE_LABELS[current.role]}</span> : null}
        </span>
        <ChevronsUpDown aria-hidden className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Organizações</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current?.slug ?? ""} onValueChange={(slug) => router.push(`/o/${slug}`)}>
          {organizations.map((o) => (
            <DropdownMenuRadioItem key={o.slug} value={o.slug}>
              <span className="truncate">{o.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/onboarding?new=1")}>
          <Plus aria-hidden /> Criar organização
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
