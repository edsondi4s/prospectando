"use client"

import { Avatar } from "@leadstudio/ui/avatar"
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
import { LogOut, Shield, User } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import * as React from "react"

export function UserMenu({ name, email }: { name: string; email: string }) {
  const router = useRouter()
  const { theme, setTheme } = useTheme()
  const formRef = React.useRef<HTMLFormElement>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-full p-1.5 text-left transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar name={name || email} className="size-7" />
          <span className="side-fade grid min-w-0 flex-1">
            <span className="truncate text-[13px] font-medium">{name || email}</span>
            <span className="truncate text-2xs text-muted-foreground">{email}</span>
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-60">
          <DropdownMenuItem onSelect={() => router.push("/account/profile")}>
            <User aria-hidden /> Perfil
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push("/account/security")}>
            <Shield aria-hidden /> Segurança
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Tema</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
            <DropdownMenuRadioItem value="dark">Escuro</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light">Claro</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">Sistema</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => formRef.current?.requestSubmit()}>
            <LogOut aria-hidden /> Sair
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <form ref={formRef} action="/auth/signout" method="post" className="hidden" />
    </>
  )
}
